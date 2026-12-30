/** @jest-environment jsdom */
// The live data of Perps runs while the user has Perps in front: its tab, or a
// pair that opened over another tab. These effects sit in the home of the tab.

import { useEffect, useRef, useSyncExternalStore } from 'react';

import { act, render } from '@testing-library/react';

import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { usePerpsAccountScopedPositionsState } from '../hooks/usePerpsAccountScopedActivePositions';
import { useIsPerpsAccountSelectionResolved } from '../hooks/usePerpsAccountScopedCacheAddress';

import { PerpsGlobalEffects } from './PerpsGlobalEffects';

const TABS = [ETabRoutes.Home, ETabRoutes.Market, ETabRoutes.Perp];
const buildRoot = (tab: ETabRoutes, ...modalPages: string[]) => ({
  index: modalPages.length,
  routes: [
    {
      name: ERootRoutes.Main,
      key: 'main',
      state: {
        key: 'tabs',
        index: TABS.indexOf(tab),
        routeNames: TABS,
        routes: TABS.map((name) => ({ name, state: { routes: [] } })),
      },
    },
    ...modalPages.map((name) => ({
      name: ERootRoutes.Modal,
      key: name,
      state: {
        routes: [
          { name: EModalRoutes.PerpModal, state: { routes: [{ name }] } },
        ],
      },
    })),
  ],
});
const PAIR = EModalPerpRoutes.MobilePerpSimpleMarket;
const DEPOSIT = EModalPerpRoutes.MobileDepositWithdrawModal;

const mockState = {
  root: buildRoot(ETabRoutes.Home),
  isLocked: false,
  isOnline: true,
  locale: 'en-US',
  walletAccount: 'a',
  indexedId: '',
  perpsAccount: 'a',
  walletAddress: '',
  boundAddress: '',
  statusReady: true,
};
const mockStateListeners = new Set<() => void>();
const mockHooks = {
  useValue: <T,>(read: (state: typeof mockState) => T): T =>
    useSyncExternalStore(
      (listener) => {
        mockStateListeners.add(listener);
        return () => mockStateListeners.delete(listener);
      },
      () => read(mockState),
    ),
};
function update(next: Partial<typeof mockState>) {
  Object.assign(mockState, next);
  mockStateListeners.forEach((listener) => listener());
}

// Stand-ins for hooks that more than one module exports.
const mockAccountHooks = {
  useWalletAccount: () => {
    const id = mockHooks.useValue(({ walletAccount }) => walletAccount);
    const indexedId = mockHooks.useValue((state) => state.indexedId);
    const address = mockHooks.useValue(({ walletAddress }) => walletAddress);
    return {
      activeAccount: {
        ready: true,
        indexedAccount: indexedId ? { id: indexedId } : undefined,
        account: { id, address: address || `0x${id}` },
        wallet: { id: 'wallet' },
      },
    };
  },
  usePerpsAccount: () => {
    const id = mockHooks.useValue(({ perpsAccount }) => perpsAccount);
    const indexedAccountId = mockHooks.useValue((state) => state.indexedId);
    const address = mockHooks.useValue(({ boundAddress }) => boundAddress);
    return [
      { accountId: id, indexedAccountId, accountAddress: address || `0x${id}` },
    ];
  },
};

const mockPreloadWithdrawal = jest
  .fn<Promise<void>, [{ accountAddress?: string }]>()
  .mockResolvedValue(undefined);
const mockRootListeners = new Set<() => void>();
const mockRouterCallbacks = new Set<(root: unknown) => void>();
const mockAppStateListeners = new Set<(state: string) => void>();
// What the background was told, in order.
const mockCalls: string[] = [];
type ITestCatalog = { universesByDex: { name: string }[][] };
const mockPrepareSymbol = jest.fn<
  { claimed: boolean; tradingUniverse: ITestCatalog } | undefined,
  []
>();
const mockRefreshCatalog = jest.fn<Promise<void>, []>();
const mockCheckStatus = jest
  .fn<Promise<void>, []>()
  .mockResolvedValue(undefined);
const mockSetRoute = jest.fn(async () => true);

const mockChart: { host?: object } = {};
jest.mock('@onekeyhq/shared/src/modules/FloatingChart', () => ({
  __esModule: true,
  default: {
    getState: () => mockChart,
    subscribe: () => () => undefined,
  },
}));
const mockChangeAccount = jest.fn<
  Promise<{ accountAddress: string | null } | undefined>,
  [{ accountId: string | null }]
>();
const mockSwitchInstrument = jest.fn<Promise<boolean>, unknown[]>();

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, listener: (state: string) => void) => {
      mockAppStateListeners.add(listener);
      return { remove: () => mockAppStateListeners.delete(listener) };
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: {
      getRootState: () => mockState.root,
      addListener: (_type: string, listener: () => void) => {
        mockRootListeners.add(listener);
        return () => mockRootListeners.delete(listener);
      },
    },
  },
  useOnRouterChange: (callback: (root: unknown) => void) =>
    useEffect(() => {
      callback(mockState.root);
      mockRouterCallbacks.add(callback);
      return () => {
        mockRouterCallbacks.delete(callback);
      };
      // The app registers the first callback only.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  useUpdateEffect: (effect: () => void, deps: unknown[]) => {
    const isFirst = useRef(true);
    useEffect(() => {
      if (!isFirst.current) return effect();
      isFirst.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
  },
}));
jest.mock('@react-navigation/core', () => ({
  useNavigation: jest.fn(),
  useIsFocused: () =>
    mockHooks.useValue(({ root: { index, routes } }) => {
      const tabs = routes[0].state as { index?: number };
      return index === 0 && tabs.index === 2;
    }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const call =
    (name: string) =>
    async (options: object = {}) => {
      mockCalls.push([name, ...Object.keys(options)].join(' '));
    };
  const target = { mode: 'perp', perpAsset: { coin: 'ETH' } };
  return {
    __esModule: true,
    default: {
      servicePassword: { refreshHyperLiquidAgentPasswordStatus: jest.fn() },
      serviceHyperliquid: {
        checkPerpsAccountStatus: () => mockCheckStatus(),
        getActiveTradeInstrumentTarget: async () => target,
        prepareInitialSymbolSelect: async () => {
          return {
            claimed: false,
            instrumentTarget: target,
            ...mockPrepareSymbol(),
          };
        },
        refreshTradingMeta: () => mockRefreshCatalog(),
        refreshActiveAssetCtxSnapshot: async () => undefined,
        hydrateActiveAssetCtxSnapshotCache: async () => undefined,
      },
      serviceHyperliquidExchange: {
        preloadUsdcWithdrawal: (params: { accountAddress?: string }) =>
          mockPreloadWithdrawal(params),
      },
      serviceHyperliquidSubscription: {
        enableSubscriptionsHandler: call('enable'),
        resumeSubscriptions: call('resume'),
        disableSubscriptionsHandler: call('disable'),
        pauseSubscriptions: call('pause'),
        forceReloadCandlesWebview: call('reload chart'),
        requestAllDexsAssetCtxsSnapshot: jest.fn(),
        setRouteSubscriptionState: () => mockSetRoute(),
      },
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => mockHooks.useValue(({ locale }) => locale),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkRestore', () => ({
  useNetworkRestore: () => ({
    isInternetReachable: mockHooks.useValue(({ isOnline }) => isOnline),
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const deriveType = { result: 'default', run: jest.fn() };
  return { usePromiseResult: () => deriveType };
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => mockAccountHooks.useWalletAccount(),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms',
  () => ({ useActiveAccount: () => mockAccountHooks.useWalletAccount() }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => {
  const instrument = [{ mode: 'perp', coin: 'ETH', assetId: 1 }];
  const viewState = [{ routeFocused: false }];
  const actions = {
    current: {
      changeActivePerpsAccount: (params: { accountId: string | null }) =>
        mockChangeAccount(params),
      hydrateAllDexsAssetCtxsSnapshotCache: jest.fn(),
      publishOrderBookOptions: jest.fn(),
      setTradeRouteViewState: jest.fn(),
      switchTradeInstrument: (...args: unknown[]) =>
        mockSwitchInstrument(...args),
      updateSubscriptions: jest.fn(),
    },
  };
  return {
    useActiveTradeInstrumentAtom: () => instrument,
    useHyperliquidActions: () => actions,
    useTradeRouteViewStateAtom: () => viewState,
    // The positions of the account that Perps has last had.
    usePerpsActivePositionAtom: () => {
      const id = mockHooks.useValue(({ perpsAccount }) => perpsAccount);
      return [
        { accountAddress: `0x${id}`, activePositions: [`position of ${id}`] },
      ];
    },
  };
});
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions',
  () => ({ capturePerpsInstrumentChangeGuard: () => () => true }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => {
  const none = [{}, jest.fn()];
  return {
    getPerpsPositionSession: () => ({ runtimeId: 'main', revision: 2 }),
    useEffectiveOrderBookTickOptionsAtom: () => none,
    usePerpsActiveAssetCtxColdCacheAtom: () => none,
    useSubscriptionActiveAtom: () => none,
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getPerpsAccountDisplaySnapshotEntry: () => undefined,
  useAccountIsAutoCreatingAtom: () => [undefined],
  useAppIsLockedAtom: () => [mockHooks.useValue(({ isLocked }) => isLocked)],
  useIndexedAccountAddressCreationStateAtom: () => [undefined],
  usePasswordAtom: () => [{ unLock: true }],
  usePerpsAccountDisplaySnapshotAtom: () => [undefined],
  usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
  usePerpsActiveAccountAtom: () => mockAccountHooks.usePerpsAccount(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockHooks.useValue(({ isLocked }) => isLocked)],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/perps', () => {
  const asset = [{ coin: 'ETH' }];
  return {
    perpsActiveOrderBookOptionsAtom: { get: async () => undefined },
    usePerpsAccountDisplayReadyAtom: () => [
      { statusReady: mockHooks.useValue(({ statusReady }) => statusReady) },
    ],
    usePerpsActiveAccountAtom: () => mockAccountHooks.usePerpsAccount(),
    usePerpsActiveAccountRefreshHookAtom: () => [{ refreshHook: 0 }],
    usePerpsActiveAssetAtom: () => asset,
    usePerpsActiveOrderBookOptionsAtom: () => [undefined],
    usePerpsBalanceNeedsMarksAtom: () => [false],
    usePerpsWebSocketConnectedAtom: () => [true],
    useTradingModeAtom: () => ['perp'],
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({
  useSpotActiveAssetAtom: () => [undefined],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/performance/perpsColdStartPerf', () => ({
  markPerpsColdStartPerf: jest.fn(),
  resetPerpsColdStartPerfSession: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/performance/perpsPerfCensus', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => {
  const debug = { checkDeps: jest.fn() };
  return { useDebugHooksDepsChangedChecker: () => debug };
});
jest.mock('../hooks/usePerpsActiveAssetCtxDisplay', () => ({}));
jest.mock('../hooks/usePrewarmPerpsTokenSelectorImages', () => ({
  usePrewarmPerpsTokenSelectorImages: jest.fn(),
}));
jest.mock('./usePerpTokenUrlSync', () => ({ usePerpTokenUrlSync: jest.fn() }));

const settle = () => act(() => jest.advanceTimersByTimeAsync(0));
async function takeCalls() {
  await settle();
  return mockCalls.splice(0);
}
/** Puts a tab in front, with modals over it, and says what that led to. */
async function show(tab: ETabRoutes, ...modalPages: string[]) {
  act(() => {
    update({ root: buildRoot(tab, ...modalPages) });
    mockRootListeners.forEach((listener) => listener());
    mockRouterCallbacks.forEach((callback) => callback(mockState.root));
  });
  return takeCalls();
}
const STARTED = ['enable', 'resume'];

beforeEach(() => {
  jest.useFakeTimers();
  mockCalls.length = 0;
  Object.assign(mockState, {
    root: buildRoot(ETabRoutes.Home),
    isLocked: false,
    isOnline: true,
    walletAccount: 'a',
    indexedId: '',
    perpsAccount: 'a',
    walletAddress: '',
    boundAddress: '',
    statusReady: true,
  });
  mockChart.host = undefined;
  mockCheckStatus.mockReset().mockImplementation(async () => {
    update({ statusReady: true });
  });
  mockSetRoute.mockClear();

  mockPreloadWithdrawal.mockClear();
  mockPrepareSymbol.mockClear();
  mockRefreshCatalog.mockReset();
  mockSwitchInstrument.mockReset().mockResolvedValue(true);
  mockChangeAccount.mockReset().mockImplementation(async ({ accountId }) => {
    update({
      perpsAccount: accountId ?? '',
      boundAddress: mockState.walletAddress,
    });
    return {
      accountAddress: mockState.walletAddress || `0x${accountId ?? ''}`,
    };
  });
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('the live data of Perps', () => {
  it('refreshes the persisted trading catalog after initial symbol selection', async () => {
    const initial = ['BTC', 'xyz:A', 'para:B', 'io:C'].map((name) => [
      { name },
    ]);
    mockPrepareSymbol.mockReturnValueOnce({
      claimed: true,
      tradingUniverse: { universesByDex: initial },
    });
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    expect(mockRefreshCatalog).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTimeAsync(1200));
    expect(mockRefreshCatalog).toHaveBeenCalledTimes(1);
  });

  it('warms withdrawals on Perps focus without blocking the trading session', async () => {
    render(<PerpsGlobalEffects />);
    await takeCalls();
    expect(mockPreloadWithdrawal).not.toHaveBeenCalled();
    mockPreloadWithdrawal.mockRejectedValueOnce(new Error('offline'));
    expect(await show(ETabRoutes.Perp)).toEqual(STARTED);
    expect(mockPreloadWithdrawal).toHaveBeenCalledTimes(1);
    expect(mockPreloadWithdrawal).toHaveBeenCalledWith({
      accountAddress: '0xa',
    });
    await show(ETabRoutes.Home);
    await show(ETabRoutes.Home, PAIR);
    expect(mockPreloadWithdrawal).toHaveBeenCalledTimes(2);
  });

  it('waits for a connected account before warming withdrawals on the active tab', async () => {
    update({ walletAccount: '', perpsAccount: '' });
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    expect(mockPreloadWithdrawal).not.toHaveBeenCalled();
    expect(mockChangeAccount).not.toHaveBeenCalled();

    act(() => update({ walletAccount: 'b', perpsAccount: 'b' }));
    await takeCalls();
    expect(mockPreloadWithdrawal).toHaveBeenCalledTimes(1);
    expect(mockPreloadWithdrawal).toHaveBeenCalledWith({
      accountAddress: '0xb',
    });
  });

  it('runs while a pair is open over another tab', async () => {
    render(<PerpsGlobalEffects />);
    expect(await takeCalls()).toEqual(['disable']);

    expect(await show(ETabRoutes.Home, PAIR)).toEqual(STARTED);
    expect(mockPrepareSymbol).toHaveBeenCalledTimes(1);
    expect(await show(ETabRoutes.Home, PAIR, DEPOSIT)).toEqual([]);
    expect(await show(ETabRoutes.Home, PAIR)).toEqual([]);
    expect(mockPrepareSymbol).toHaveBeenCalledTimes(1);

    expect(await show(ETabRoutes.Home)).toEqual(['disable']);
    const pauseDelay = timerUtils.getTimeDurationMs({ minute: 5, seconds: 30 });
    await act(() => jest.advanceTimersByTimeAsync(pauseDelay));
    expect(await takeCalls()).toEqual(['pause']);
  });

  it('starts with the tab that a pair mounts behind it', async () => {
    await show(ETabRoutes.Market, PAIR);
    render(<PerpsGlobalEffects />);
    expect(await takeCalls()).toEqual(STARTED);
    expect(mockPrepareSymbol).toHaveBeenCalledTimes(1);
  });

  it('stops when Perps is left after a pair over its own tab', async () => {
    await show(ETabRoutes.Perp);
    render(<PerpsGlobalEffects />);
    expect(await takeCalls()).toEqual(STARTED);

    expect(await show(ETabRoutes.Perp, PAIR)).toEqual([]);
    expect(await show(ETabRoutes.Perp)).toEqual([]);
    expect(await show(ETabRoutes.Home)).toEqual(['disable']);
    expect(mockPrepareSymbol).toHaveBeenCalledTimes(1);
  });

  it('does not run for another modal over another tab', async () => {
    render(<PerpsGlobalEffects />);
    await takeCalls();
    expect(await show(ETabRoutes.Home, DEPOSIT)).toEqual([]);
    expect(mockPrepareSymbol).not.toHaveBeenCalled();
  });

  it.each([
    ['its own tab', ETabRoutes.Perp, []],
    ['a pair over another tab', ETabRoutes.Home, [PAIR]],
  ])(
    'rests while the app is locked or in the background with %s',
    async (_name, tab, modalPages) => {
      await show(tab, ...modalPages);
      render(<PerpsGlobalEffects />);
      expect(await takeCalls()).toEqual(STARTED);

      act(() => update({ isLocked: true }));
      expect(await takeCalls()).toEqual(['disable']);
      act(() => update({ isLocked: false }));
      expect(await takeCalls()).toEqual(STARTED);

      const setAppState = (state: string) =>
        act(() => mockAppStateListeners.forEach((listener) => listener(state)));
      setAppState('background');
      expect(await takeCalls()).toEqual(['disable nativeBackground']);
      setAppState('active');
      expect(await takeCalls()).toEqual(['resume positionSession']);
    },
  );

  it('recovers under a pair over another tab when the network returns', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Home, PAIR);
    act(() => update({ isOnline: false }));
    expect(await takeCalls()).toEqual([]);
    act(() => update({ isOnline: true }));
    expect(await takeCalls()).toEqual([
      'enable',
      'resume forceReconnect',
      'reload chart',
    ]);
    // Without `force`, which would clear an order that is being entered.
    expect(mockSwitchInstrument).toHaveBeenCalledWith({
      mode: 'perp',
      coin: 'ETH',
      force: undefined,
    });
  });

  it('recovers from a new language under a pair over another tab', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Home);
    act(() => update({ locale: 'de' }));
    expect(await takeCalls()).toEqual([]);
    expect(await show(ETabRoutes.Home, PAIR)).toEqual([
      ...STARTED,
      'enable',
      'resume forceRebuild',
      'reload chart',
    ]);
  });
});

describe('the account of Perps', () => {
  it('stays idle until first use, then follows wallet changes even on Home', async () => {
    render(<PerpsGlobalEffects />);
    await settle();
    expect(mockChangeAccount).not.toHaveBeenCalled();
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    act(() => update({ walletAccount: 'b' }));
    await settle();
    expect(mockState.perpsAccount).toBe('b');
    await show(ETabRoutes.Perp);
    await act(() => jest.advanceTimersByTimeAsync(600));
    expect(mockChangeAccount).toHaveBeenCalledTimes(2);
    expect(mockCheckStatus).toHaveBeenCalledTimes(2);
  });

  it('does not restart trading checks when Home changes networks on the same indexed account', async () => {
    update({ indexedId: 'hd-1--0' });
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    act(() => update({ walletAccount: 'btc', walletAddress: 'bc1' }));
    await show(ETabRoutes.Perp);
    await act(() => jest.advanceTimersByTimeAsync(600));
    expect(mockChangeAccount).toHaveBeenCalledTimes(1);
    expect(mockCheckStatus).toHaveBeenCalledTimes(1);
  });

  it('only restores missing live status on return to the same address', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    for (const statusReady of [true, false]) {
      await show(ETabRoutes.Home);
      // A Home deposit on B, then opening a market on A, can leave the
      // same final binding with the previous trading session torn down.
      act(() => update({ perpsAccount: 'a', statusReady }));
      await show(ETabRoutes.Perp);
      await act(() => jest.advanceTimersByTimeAsync(600));
      expect(mockChangeAccount).toHaveBeenCalledTimes(1);
      expect(mockCheckStatus).toHaveBeenCalledTimes(statusReady ? 1 : 2);
    }
  });

  it('ignores an older result after switching back during selection', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    const pending = Promise.withResolvers<{ accountAddress: string }>();
    mockChangeAccount.mockReturnValueOnce(pending.promise);
    act(() => update({ walletAccount: 'b' }));
    act(() => update({ walletAddress: '0xbb' }));
    await show(ETabRoutes.Home);
    act(() => update({ walletAccount: 'a' }));
    await show(ETabRoutes.Perp);
    await act(async () => pending.resolve({ accountAddress: '0xb' }));
    expect(
      mockChangeAccount.mock.calls.map(([params]) => params.accountId),
    ).toEqual(['a', 'b', 'a']);
    expect(mockCheckStatus).toHaveBeenCalledTimes(2);
  });

  it('repairs a late Home binding even during a status check', async () => {
    const checking = Promise.withResolvers<void>();
    mockCheckStatus.mockReturnValueOnce(checking.promise);
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    await show(ETabRoutes.Perp);
    expect(mockChangeAccount).toHaveBeenCalledTimes(1);
    act(() => update({ perpsAccount: 'b' }));
    await settle();
    expect(mockState.perpsAccount).toBe('a');
    await act(async () => checking.resolve());
  });

  it('cancels a stale focus check if the user leaves during its delay', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    await act(() =>
      jest.advanceTimersByTimeAsync(timerUtils.getTimeDurationMs({ hour: 2 })),
    );
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    await act(() => jest.advanceTimersByTimeAsync(600));
    expect(mockCheckStatus).toHaveBeenCalledTimes(1);
    await show(ETabRoutes.Perp);
    await act(() => jest.advanceTimersByTimeAsync(600));
    expect(mockCheckStatus).toHaveBeenCalledTimes(2);
  });

  it('still follows a connected wallet changing its address under a deposit', async () => {
    const external = 'external--60--wallet';
    update({
      walletAccount: external,
      perpsAccount: external,
      walletAddress: '0xa',
      boundAddress: '0xa',
    });
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home, DEPOSIT);
    act(() => update({ walletAddress: '0xb' }));
    await settle();
    expect(mockChangeAccount).toHaveBeenCalledTimes(2);
    act(() => update({ walletAccount: '', walletAddress: '' }));
    await settle();
    expect(mockState.perpsAccount).toBe('');
  });

  it('checks the connected address if Home won the concurrent selection', async () => {
    const external = 'external--60--wallet';
    update({
      walletAccount: external,
      perpsAccount: external,
      walletAddress: '0xa',
      boundAddress: '0xa',
    });
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    mockChangeAccount.mockResolvedValueOnce(undefined);
    act(() => update({ walletAddress: '0xb' }));
    await settle();
    act(() => update({ boundAddress: '0xb', statusReady: false }));
    await act(() => jest.advanceTimersByTimeAsync(600));
    expect(mockCheckStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps the account in sync for a floating chart over another tab', async () => {
    mockChart.host = {};
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    act(() => update({ walletAccount: 'b' }));
    await settle();
    expect(mockState.perpsAccount).toBe('b');
  });

  it('retries an interrupted wallet change on the next visit', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    await show(ETabRoutes.Home);
    mockChangeAccount.mockResolvedValueOnce(undefined);
    act(() => update({ walletAccount: 'b' }));
    await settle();
    expect(mockState.perpsAccount).toBe('a');
    await show(ETabRoutes.Perp);
    expect(mockState.perpsAccount).toBe('b');
    expect(mockCheckStatus).toHaveBeenCalledTimes(2);
  });

  it('skips a status check on a superseded or unavailable selection', async () => {
    render(<PerpsGlobalEffects />);
    await show(ETabRoutes.Perp);
    mockCheckStatus.mockClear();
    mockChangeAccount
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ accountAddress: null });
    act(() => update({ walletAccount: 'b' }));
    await settle();
    act(() => update({ walletAccount: 'c' }));
    await settle();
    expect(mockCheckStatus).not.toHaveBeenCalled();
  });

  let shown: { canSubmit: boolean; positions: unknown[] } | undefined;
  function PairPage() {
    const canSubmit = useIsPerpsAccountSelectionResolved();
    const { activePositions } = usePerpsAccountScopedPositionsState();
    useEffect(() => {
      shown = { canSubmit, positions: activePositions };
    }, [activePositions, canSubmit]);
    return null;
  }

  it.each([
    ['before Perps was ever in use', false],
    ['after Perps was in use', true],
  ])('is the one the wallet was switched to %s', async (_name, wasInUse) => {
    render(<PerpsGlobalEffects />);
    if (wasInUse) {
      await show(ETabRoutes.Perp);
      await show(ETabRoutes.Home);
    }
    const selection = Promise.withResolvers<void>();
    mockChangeAccount.mockImplementation(async ({ accountId }) => {
      await selection.promise;
      update({ perpsAccount: accountId ?? '' });
      return { accountAddress: `0x${accountId ?? ''}` };
    });
    act(() => update({ walletAccount: 'b' }));
    mockPreloadWithdrawal.mockClear();
    await show(ETabRoutes.Home, PAIR);
    render(<PairPage />);
    expect(mockChangeAccount).toHaveBeenLastCalledWith(
      expect.objectContaining({ accountId: 'b' }),
    );
    // Until then nothing of the former account shows, nor can be traded.
    expect(shown).toEqual({ canSubmit: false, positions: [] });
    expect(mockPreloadWithdrawal).not.toHaveBeenCalled();

    await act(async () => selection.resolve());
    expect(shown).toEqual({ canSubmit: true, positions: ['position of b'] });
    expect(mockPreloadWithdrawal).toHaveBeenLastCalledWith({
      accountAddress: '0xb',
    });
  });
});
