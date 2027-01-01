import { act, renderHook, waitFor } from '@testing-library/react-native';

import { Toast } from '@onekeyhq/components';
import type { IUsdcWithdrawDestinationId } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import { useUsdcWithdrawRouting } from './useUsdcWithdrawRouting';
import { useWithdrawRetry } from './useWithdrawRetry';

const config: { withdrawChannel?: 'cctp' | 'legacy' } = {};
const settings: { lastUsdcWithdrawDestinationId: IUsdcWithdrawDestinationId } =
  {
    lastUsdcWithdrawDestinationId: 'base',
  };
const getRoute = jest.fn<
  Promise<'bridge' | 'cctp'>,
  [{ destinationId: IUsdcWithdrawDestinationId; forceRefresh: boolean }]
>();
let focused = true;
let online = true;
const visibilityListeners = new Set<(visible: boolean) => void>();
const setSettings = jest.fn(
  (update: (current: typeof settings) => typeof settings) => {
    Object.assign(settings, update(settings));
  },
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquidExchange: {
      getUsdcWithdrawRoute: (params: {
        destinationId: IUsdcWithdrawDestinationId;
        forceRefresh: boolean;
      }) => getRoute(params),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCommonConfigPersistAtom: () => [{ perpConfigCommon: config }],
  usePerpsCustomSettingsAtom: () => [settings, setSettings],
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => focused,
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: (listener: (visible: boolean) => void) => {
    visibilityListeners.add(listener);
    return () => visibilityListeners.delete(listener);
  },
  useDeferredPromise: jest.requireActual(
    '../../../../../../../components/src/hooks/useDeferredPromise',
  ).useDeferredPromise,
  useNetInfo: () => ({ isRawInternetReachable: online }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

const onRoutingChange = jest.fn();
const initialProps = { enabled: true, isSubmitting: false, onRoutingChange };

describe('open withdrawal form routing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    getRoute.mockReset().mockResolvedValue('cctp');
    config.withdrawChannel = undefined;
    settings.lastUsdcWithdrawDestinationId = 'arbitrum';
    focused = true;
    online = true;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each(['ethereum', 'avalanche', 'optimism', 'base'] as const)(
    'keeps %s on CCTP when Arbitrum uses the bridge',
    async (id) => {
      getRoute.mockResolvedValueOnce('bridge');
      const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
        initialProps,
      });
      await waitFor(() => expect(result.current.withdrawRoute).toBe('bridge'));
      expect(
        result.current.withdrawDestinations.map(({ id: value }) => value),
      ).toEqual([
        'ethereum',
        'avalanche',
        'optimism',
        'arbitrum',
        'base',
        'hyperevm',
      ]);
      onRoutingChange.mockClear();
      settings.lastUsdcWithdrawDestinationId = id;
      rerender(initialProps);
      expect(result.current.withdrawDestinationId).toBe(id);
      expect(result.current.withdrawRoute).toBe('cctp');
      await waitFor(() =>
        expect(result.current.isWithdrawRouteReady).toBe(true),
      );
      expect(getRoute).toHaveBeenLastCalledWith({
        destinationId: id,
        forceRefresh: false,
      });
      expect(setSettings).not.toHaveBeenCalled();
      expect(onRoutingChange).not.toHaveBeenCalled();
      getRoute.mockResolvedValueOnce('bridge');
      settings.lastUsdcWithdrawDestinationId = 'arbitrum';
      rerender(initialProps);
      await waitFor(() =>
        expect(result.current.isWithdrawRouteReady).toBe(true),
      );
      expect(result.current.withdrawRoute).toBe('bridge');
    },
  );

  it('ignores an outstanding bridge response after the user picks Base', async () => {
    let finish!: (route: 'bridge') => void;
    getRoute.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
      initialProps,
    });
    await waitFor(() => expect(getRoute).toHaveBeenCalledTimes(1));
    settings.lastUsdcWithdrawDestinationId = 'base';
    rerender(initialProps);
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    await act(async () => {
      finish('bridge');
    });
    expect(result.current.withdrawDestinationId).toBe('base');
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(onRoutingChange).not.toHaveBeenCalled();
  });

  it('preserves HyperEVM when Hyperliquid switches to bridge', async () => {
    settings.lastUsdcWithdrawDestinationId = 'hyperevm';
    getRoute.mockResolvedValue('bridge');
    const { result } = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    expect(result.current.withdrawDestinationId).toBe('hyperevm');
    expect(setSettings).not.toHaveBeenCalled();
  });

  it('uses a recent route for display only until the new lookup succeeds', async () => {
    settings.lastUsdcWithdrawDestinationId = 'arbitrum';
    getRoute.mockResolvedValueOnce('bridge');
    const first = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() =>
      expect(first.result.current.isWithdrawRouteReady).toBe(true),
    );
    first.unmount();
    getRoute.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(useUsdcWithdrawRouting, { initialProps });
    expect(result.current.withdrawRoute).toBe('bridge');
    expect(result.current.isWithdrawRouteReady).toBe(false);
    await waitFor(() =>
      expect(result.current.hasWithdrawRouteFetchFailed).toBe(true),
    );
    expect(result.current.isWithdrawRouteReady).toBe(false);
    await act(async () => {
      await result.current.refreshWithdrawRoute();
    });
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(result.current.isWithdrawRouteReady).toBe(true);
  });

  it('previews CCTP on a cold open and does not change the saved chain on error', async () => {
    settings.lastUsdcWithdrawDestinationId = 'base';
    jest.setSystemTime(Date.now() + 600_000);
    getRoute.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(useUsdcWithdrawRouting, { initialProps });
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(result.current.isWithdrawRouteReady).toBe(false);
    await waitFor(() =>
      expect(result.current.hasWithdrawRouteFetchFailed).toBe(true),
    );
    expect(settings.lastUsdcWithdrawDestinationId).toBe('base');
    expect(setSettings).not.toHaveBeenCalled();
  });

  it.each(['base', 'ethereum', 'hyperevm', 'arbitrum'] as const)(
    'moves an open %s form to Arbitrum and requests a fresh amount confirmation',
    async (destinationId) => {
      jest.setSystemTime(Date.now() + 600_000);
      settings.lastUsdcWithdrawDestinationId = destinationId;
      const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
        initialProps,
      });
      await waitFor(() =>
        expect(result.current.isWithdrawRouteReady).toBe(true),
      );
      expect(result.current.withdrawRoute).toBe('cctp');
      config.withdrawChannel = 'legacy';
      rerender(initialProps);
      await waitFor(() => expect(result.current.withdrawRoute).toBe('bridge'));
      expect(result.current.withdrawDestinationId).toBe('arbitrum');
      expect(result.current.withdrawDestinations.map(({ id }) => id)).toEqual([
        'arbitrum',
      ]);
      expect(onRoutingChange).toHaveBeenCalledTimes(1);
      expect(settings.lastUsdcWithdrawDestinationId).toBe('arbitrum');
    },
  );

  it('restores normal destinations without silently restoring the previous chain', async () => {
    settings.lastUsdcWithdrawDestinationId = 'base';
    config.withdrawChannel = 'legacy';
    getRoute.mockResolvedValue('bridge');
    const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
      initialProps,
    });
    await waitFor(() => expect(getRoute).toHaveBeenCalled());
    config.withdrawChannel = 'cctp';
    getRoute.mockResolvedValue('cctp');
    rerender(initialProps);
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(result.current.withdrawDestinationId).toBe('arbitrum');
    expect(result.current.withdrawDestinations).toHaveLength(6);
    expect(onRoutingChange).toHaveBeenCalledTimes(1);
  });

  it('discards a delayed CCTP result after the emergency switch arrives', async () => {
    let resolveRoute!: (route: 'cctp') => void;
    getRoute.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRoute = resolve;
      }),
    );
    const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
      initialProps,
    });
    await waitFor(() => expect(getRoute).toHaveBeenCalled());
    config.withdrawChannel = 'legacy';
    rerender(initialProps);
    await act(async () => {
      resolveRoute('cctp');
    });
    expect(result.current.withdrawRoute).toBe('bridge');
    expect(result.current.withdrawDestinations.map(({ id }) => id)).toEqual([
      'arbitrum',
    ]);
  });

  it('keeps signing stable and applies the changed policy after submission finishes', async () => {
    settings.lastUsdcWithdrawDestinationId = 'base';
    const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
      initialProps,
    });
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    expect(result.current.withdrawRoute).toBe('cctp');
    rerender({ ...initialProps, isSubmitting: true });
    config.withdrawChannel = 'legacy';
    rerender({ ...initialProps, isSubmitting: true });
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(result.current.withdrawDestinationId).toBe('base');
    expect(onRoutingChange).not.toHaveBeenCalled();
    rerender(initialProps);
    await waitFor(() => expect(result.current.withdrawRoute).toBe('bridge'));
    expect(onRoutingChange).toHaveBeenCalledTimes(1);
  });

  it('retains the route after a failed refresh and recovers on the next refresh', async () => {
    const { result } = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    expect(result.current.withdrawRoute).toBe('cctp');
    getRoute.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await expect(
        result.current.refreshWithdrawRoute(),
      ).resolves.toBeUndefined();
    });
    expect(result.current.withdrawRoute).toBe('cctp');
    expect(onRoutingChange).not.toHaveBeenCalled();
    getRoute.mockResolvedValue('bridge');
    await act(async () => {
      await result.current.refreshWithdrawRoute();
    });
    expect(result.current.withdrawRoute).toBe('bridge');
    expect(onRoutingChange).toHaveBeenCalledTimes(1);
  });

  it('offers retry after a policy timeout and restores the normal action after recovery', async () => {
    jest.setSystemTime(Date.now() + 600_000);
    getRoute.mockRejectedValueOnce(new Error('timeout'));
    const { result } = renderHook(() => {
      const route = useUsdcWithdrawRouting(initialProps);
      return useWithdrawRetry({
        scopeKey: route.withdrawDestinationId,
        routeReady: route.isWithdrawRouteReady,
        enabled: true,
        ready: route.isWithdrawRouteReady,
        errorMessage: 'Please try again',
        routeFailed: route.hasWithdrawRouteFetchFailed,
        retryRoute: route.retryWithdrawRoute,
      });
    });
    await waitFor(() => expect(result.current.showRetry).toBe(true));
    expect(Toast.error).toHaveBeenCalledWith({ title: 'Please try again' });
    await act(async () => {
      await result.current.retry();
    });
    expect(getRoute).toHaveBeenCalledTimes(2);
    expect(getRoute).toHaveBeenLastCalledWith({
      destinationId: 'arbitrum',
      forceRefresh: true,
    });
    expect(result.current.showRetry).toBe(false);
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(onRoutingChange).not.toHaveBeenCalled();
  });

  it.each(['bridge', 'cctp', 'offline'] as const)(
    'rechecks routing before retrying failed CCTP checks when the route is %s',
    async (nextRoute) => {
      const retryFee = jest.fn(async () => {});
      const retryReserve = jest.fn(async () => {});
      const { result } = renderHook(() => {
        const route = useUsdcWithdrawRouting(initialProps);
        const cctp = route.withdrawRoute === 'cctp';
        const retry = useWithdrawRetry({
          scopeKey: route.withdrawRoute,
          routeReady: route.isWithdrawRouteReady,
          routeFailed: route.hasWithdrawRouteFetchFailed,
          enabled: true,
          ready: !cctp && route.isWithdrawRouteReady,
          errorMessage: 'Retry',
          retryRoute: route.retryWithdrawRoute,
          retryFee: cctp ? retryFee : undefined,
          retryReserve: cctp ? retryReserve : undefined,
        });
        return { ...route, ...retry };
      });
      await waitFor(() => expect(result.current.showRetry).toBe(true));
      const pending = Promise.withResolvers<'bridge' | 'cctp'>();
      getRoute.mockReturnValueOnce(pending.promise);
      await act(async () => {
        void result.current.retry();
      });
      expect(getRoute).toHaveBeenLastCalledWith({
        destinationId: 'arbitrum',
        forceRefresh: true,
      });
      expect(retryFee).not.toHaveBeenCalled();
      expect(retryReserve).not.toHaveBeenCalled();
      await act(async () => {
        if (nextRoute === 'offline') pending.reject(new Error('offline'));
        else pending.resolve(nextRoute);
      });
      expect(result.current.showRetry).toBe(nextRoute !== 'bridge');
      expect(result.current.hasWithdrawRouteFetchFailed).toBe(
        nextRoute === 'offline',
      );
      expect(retryFee).toHaveBeenCalledTimes(nextRoute === 'cctp' ? 1 : 0);
      expect(retryReserve).toHaveBeenCalledTimes(nextRoute === 'cctp' ? 1 : 0);
    },
  );

  it('requires a new confirmation after a failed submission before enabling the form again', async () => {
    const { result, rerender } = renderHook(useUsdcWithdrawRouting, {
      initialProps,
    });
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    rerender({ ...initialProps, isSubmitting: true });
    const next = Promise.withResolvers<'bridge'>();
    getRoute.mockReturnValue(next.promise);
    act(() => result.current.setRouteResult(undefined));
    rerender(initialProps);
    expect(result.current.isWithdrawRouteReady).toBe(false);
    await act(async () => next.resolve('bridge'));
    expect(result.current.withdrawRoute).toBe('bridge');
    expect(result.current.isWithdrawRouteReady).toBe(true);
  });

  it('refreshes on focus and reconnect', async () => {
    const { rerender } = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() => expect(getRoute).toHaveBeenCalledTimes(1));
    focused = false;
    rerender(initialProps);
    focused = true;
    rerender(initialProps);
    await waitFor(() => expect(getRoute).toHaveBeenCalledTimes(2));
    online = false;
    rerender(initialProps);
    online = true;
    rerender(initialProps);
    await waitFor(() => expect(getRoute).toHaveBeenCalledTimes(3));
  });

  it('refreshes immediately when the app becomes visible again', async () => {
    const { unmount } = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() => expect(getRoute).toHaveBeenCalledTimes(1));
    await act(async () => {
      visibilityListeners.forEach((listener) => listener(true));
    });
    expect(getRoute).toHaveBeenCalledTimes(2);
    expect(getRoute).toHaveBeenLastCalledWith({
      destinationId: 'arbitrum',
      forceRefresh: false,
    });
    unmount();
    expect(visibilityListeners.size).toBe(0);
  });

  it('does not poll the route while idle and still uses the cache on resume', async () => {
    const { result } = renderHook(useUsdcWithdrawRouting, { initialProps });
    await waitFor(() => expect(result.current.isWithdrawRouteReady).toBe(true));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(90_000);
    });
    expect(getRoute).toHaveBeenCalledTimes(1);
    expect(getRoute).toHaveBeenCalledWith({
      destinationId: 'arbitrum',
      forceRefresh: false,
    });
    await act(async () => {
      visibilityListeners.forEach((listener) => listener(true));
    });
    expect(getRoute).toHaveBeenCalledTimes(2);
    expect(getRoute).toHaveBeenLastCalledWith({
      destinationId: 'arbitrum',
      forceRefresh: false,
    });
  });
});

describe('withdrawal retry action', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    focused = true;
  });

  it('ignores speculative CCTP failures until Arbitrum confirms the route', () => {
    const props = {
      scopeKey: 'arbitrum:cctp',
      routeReady: false,
      enabled: true,
      ready: false,
      errorMessage: 'Retry',
      retryRoute: async () => true,
      retryFee: jest.fn(async () => {}),
      retryReserve: jest.fn(async () => {}),
    };
    const { result, rerender } = renderHook(useWithdrawRetry, {
      initialProps: props,
    });
    expect(result.current.showRetry).toBe(false);
    rerender({
      ...props,
      scopeKey: 'arbitrum:bridge',
      routeReady: true,
      ready: true,
      retryFee: undefined,
      retryReserve: undefined,
    });
    expect(Toast.error).not.toHaveBeenCalled();
    rerender({ ...props, routeReady: true });
    expect(result.current.showRetry).toBe(true);
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it('drops pending checks if the account changes during route validation', async () => {
    const validation = Promise.withResolvers<boolean>();
    const retryFee = jest.fn(async () => {});
    const props = {
      scopeKey: 'a:arbitrum',
      routeReady: true,
      enabled: true,
      ready: false,
      errorMessage: 'Retry',
      retryRoute: () => validation.promise,
      retryFee,
    };
    const { result, rerender } = renderHook(useWithdrawRetry, {
      initialProps: props,
    });
    await act(async () => {
      void result.current.retry();
    });
    rerender({ ...props, scopeKey: 'b:arbitrum' });
    await act(async () => validation.resolve(true));
    expect(retryFee).not.toHaveBeenCalled();
  });

  it('releases retry on a scope change without a late completion unlocking the next retry', async () => {
    const first = Promise.withResolvers<void>();
    const next = Promise.withResolvers<void>();
    const props = {
      scopeKey: 'a:base',
      routeReady: true,
      enabled: true,
      ready: false,
      errorMessage: 'Retry',
      retryRoute: async () => true,
      retryFee: () => first.promise,
    };
    const { result, rerender } = renderHook(useWithdrawRetry, {
      initialProps: props,
    });
    await act(async () => {
      void result.current.retry();
    });
    rerender({
      ...props,
      scopeKey: 'a:hyperevm',
      ready: true,
      retryFee: undefined,
    });
    expect(result.current.showRetry).toBe(false);
    expect(result.current.isRetrying).toBe(false);
    rerender({ ...props, scopeKey: 'b:base', retryFee: () => next.promise });
    await act(async () => {
      void result.current.retry();
    });
    await act(async () => first.resolve());
    expect(result.current.isRetrying).toBe(true);
    await act(async () => next.resolve());
    expect(result.current.isRetrying).toBe(false);
  });

  it('notifies once and allows another toast after a failed manual retry', async () => {
    let finish!: () => void;
    const retryFee = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const retryReserve = jest.fn(async () => {});
    const props = {
      scopeKey: 'a:base',
      routeReady: true,
      enabled: true,
      ready: false,
      errorMessage: 'Retry',
      retryRoute: async () => true,
      retryFee,
      retryReserve,
    };
    const { result, rerender } = renderHook(useWithdrawRetry, {
      initialProps: props,
    });
    rerender({ ...props, retryFee: undefined, retryReserve: undefined });
    rerender(props);
    expect(Toast.error).toHaveBeenCalledTimes(1);
    await act(async () => {
      void result.current.retry();
      void result.current.retry();
    });
    expect(result.current.isRetrying).toBe(true);
    expect(result.current.showRetry).toBe(true);
    expect(retryFee).toHaveBeenCalledTimes(1);
    expect(retryReserve).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
    });
    expect(result.current.isRetrying).toBe(false);
    expect(result.current.showRetry).toBe(true);
    expect(Toast.error).toHaveBeenCalledTimes(2);
    rerender({
      ...props,
      ready: true,
      retryFee: undefined,
      retryReserve: undefined,
    });
    expect(result.current.showRetry).toBe(false);
    rerender(props);
    expect(Toast.error).toHaveBeenCalledTimes(3);
  });

  it('does not override a disabled flow or toast from an unfocused form', async () => {
    const retryRoute = jest.fn(async () => true);
    const props = {
      scopeKey: 'a:base',
      routeReady: false,
      enabled: false,
      ready: false,
      errorMessage: 'Retry',
      routeFailed: true,
      retryRoute,
    };
    const { result, rerender } = renderHook(useWithdrawRetry, {
      initialProps: props,
    });
    expect(result.current.showRetry).toBe(false);
    await result.current.retry();
    expect(retryRoute).not.toHaveBeenCalled();
    focused = false;
    rerender({ ...props, enabled: true });
    expect(Toast.error).not.toHaveBeenCalled();
    focused = true;
    rerender({ ...props, enabled: true });
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });
});
