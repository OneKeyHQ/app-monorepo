/** @jest-environment jsdom */

import { StrictMode, Suspense } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { useTokenOfferProtocols } from './useTokenOfferProtocols';

const mockReads: Array<{
  resolve: (value: IStakeProtocolListItem[]) => void;
  reject: (error: Error) => void;
  strict: boolean;
}> = [];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: ({ throwOnReadError }: { throwOnReadError: boolean }) =>
        new Promise<IStakeProtocolListItem[]>((resolve, reject) =>
          mockReads.push({ resolve, reject, strict: throwOnReadError }),
        ),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/components', () => {
  const deferred = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferred.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});

beforeEach(() => {
  mockReads.length = 0;
});

it('loads offers after React reconnects effects in Strict Mode', async () => {
  const list: IStakeProtocolListItem[] = [];
  const view = renderHook(
    () =>
      useTokenOfferProtocols({
        scopeKey: 'a',
        accountId: 'a',
        networkId: 'n',
        symbol: 'ETH',
        isDesktop: true,
      }),
    { wrapper: StrictMode },
  );
  await waitFor(() => expect(mockReads.length).toBeGreaterThan(0));
  await act(async () => {
    mockReads.at(-1)?.resolve(list);
  });
  await waitFor(() => expect(view.result.current.protocols).toBe(list));
  expect(view.result.current.isLoading).toBe(false);
  const initialCount = mockReads.length;
  let pending: Promise<void> | undefined;
  act(() => {
    pending = view.result.current.run();
  });
  await waitFor(() => expect(mockReads.length).toBe(initialCount + 1));
  await act(async () => {
    mockReads.at(-1)?.resolve([]);
    await pending;
  });
});

it('refreshes after a suspended desktop offer is revealed', async () => {
  const never = new Promise<never>(() => undefined);
  function Offers({ hidden }: { hidden: boolean }) {
    const value = useTokenOfferProtocols({
      scopeKey: 'a',
      accountId: 'a',
      networkId: 'n',
      symbol: 'ETH',
      isDesktop: true,
    });
    if (hidden) throw never;
    return (
      <button type="button" onClick={() => void value.run()}>
        {value.protocols ? 'refresh' : 'loading'}
      </button>
    );
  }
  const view = render(
    <Suspense fallback={<span>hidden</span>}>
      <Offers hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([]));
  expect(screen.getByText('refresh')).toBeTruthy();
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Offers hidden />
    </Suspense>,
  );
  expect(screen.getByText('hidden')).toBeTruthy();
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Offers hidden={false} />
    </Suspense>,
  );
  fireEvent.click(screen.getByText('refresh'));
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([]));
});

it('clears old desktop offers immediately and rejects late A–B–A responses', async () => {
  const options = {
    scopeKey: 'a',
    accountId: 'a',
    networkId: 'n',
    symbol: 'ETH',
    isDesktop: true,
  };
  const first: IStakeProtocolListItem[] = [];
  const latest: IStakeProtocolListItem[] = [];
  const oldB: IStakeProtocolListItem[] = [];
  const view = renderHook((input) => useTokenOfferProtocols(input), {
    initialProps: options,
  });
  expect(view.result.current.isLoading).toBe(true);
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve(first));
  expect(view.result.current.protocols).toBe(first);
  view.rerender({ ...options, scopeKey: 'b', accountId: 'b' });
  expect(view.result.current.protocols).toBeUndefined();
  expect(view.result.current.isLoading).toBe(true);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  view.rerender(options);
  expect(view.result.current.protocols).toBeUndefined();
  expect(view.result.current.isLoading).toBe(true);
  await waitFor(() => expect(mockReads).toHaveLength(3));
  await act(async () => mockReads[2].resolve(latest));
  await act(async () => mockReads[1].resolve(oldB));
  expect(view.result.current.protocols).toBe(latest);
  expect(view.result.current.isLoading).toBe(false);
});

it('keeps a same-scope result while refreshing and leaves loading after a failure', async () => {
  const options = {
    scopeKey: 'a',
    accountId: 'a',
    networkId: 'n',
    symbol: 'ETH',
    isDesktop: true,
  };
  const list: IStakeProtocolListItem[] = [];
  const view = renderHook(() => useTokenOfferProtocols(options));
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve(list));
  const fetchedAt = view.result.current.fetchedAt;
  let pending: Promise<void> | undefined;
  act(() => {
    pending = view.result.current.run();
  });
  await waitFor(() => expect(mockReads).toHaveLength(2));
  expect(view.result.current.protocols).toBe(list);
  await act(async () => {
    mockReads[1].reject(new Error('offline'));
    await pending;
  });
  expect(view.result.current.protocols).toBe(list);
  expect(view.result.current.hasError).toBe(true);
  expect(view.result.current.isLoading).toBe(false);
  expect(view.result.current.fetchedAt).toBe(fetchedAt);
});

it('does not apply the first A request after returning to A', async () => {
  const options = {
    scopeKey: 'a',
    accountId: 'a',
    networkId: 'n',
    symbol: 'ETH',
    isDesktop: true,
  };
  const first: IStakeProtocolListItem[] = [];
  const latest: IStakeProtocolListItem[] = [];
  const view = renderHook((input) => useTokenOfferProtocols(input), {
    initialProps: options,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  view.rerender({ ...options, scopeKey: 'b', accountId: 'b' });
  await waitFor(() => expect(mockReads).toHaveLength(2));
  view.rerender(options);
  await waitFor(() => expect(mockReads).toHaveLength(3));
  await act(async () => mockReads[2].resolve(latest));
  await act(async () => mockReads[0].resolve(first));
  expect(view.result.current.protocols).toBe(latest);
  await act(async () => mockReads[1].resolve([]));
});

it('retains the existing non-desktop offer while a new account loads', async () => {
  const options = {
    scopeKey: 'a',
    accountId: 'a',
    networkId: 'n',
    symbol: 'ETH',
    isDesktop: false,
  };
  const list: IStakeProtocolListItem[] = [];
  const view = renderHook((input) => useTokenOfferProtocols(input), {
    initialProps: options,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  expect(mockReads[0].strict).toBe(false);
  await act(async () => mockReads[0].resolve(list));
  view.rerender({ ...options, scopeKey: 'b', accountId: 'b' });
  expect(view.result.current.protocols).toBe(list);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([]));
});

it('distinguishes a desktop read failure from a successful empty retry', async () => {
  const view = renderHook(() =>
    useTokenOfferProtocols({ scopeKey: 'a', symbol: 'ETH', isDesktop: true }),
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  expect(mockReads[0].strict).toBe(true);
  await act(async () => mockReads[0].reject(new Error('timeout')));
  expect(view.result.current.hasError).toBe(true);
  expect(view.result.current.isLoading).toBe(false);
  expect(view.result.current.protocols).toBeUndefined();
  expect(view.result.current.fetchedAt).toBe(0);
  let retry: Promise<void> | undefined;
  act(() => {
    retry = view.result.current.run();
  });
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => {
    mockReads[1].resolve([]);
    await retry;
  });
  expect(view.result.current.protocols).toEqual([]);
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.fetchedAt).toBeGreaterThan(0);
});
