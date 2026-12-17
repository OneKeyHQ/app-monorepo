/** @jest-environment jsdom */

import { useMarketBasicConfig } from '.';

import { act, renderHook } from '@testing-library/react';
let mockLocale = 'en-US';
let mockValidUntil: number | undefined;
let mockHasConfig = false;
let mockTimeZone = 'Asia/Shanghai';
jest.mock('@onekeyhq/shared/src/utils/timeZoneUtils', () => ({
  getDeviceTimeZone: () => mockTimeZone,
}));
const mockRun = jest.fn(async () => undefined);
let mockRequest: () => Promise<unknown>;
let mockPromiseOptions: Record<string, unknown> | undefined;
jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => mockLocale,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    request: () => Promise<unknown>,
    _deps: unknown[],
    options?: Record<string, unknown>,
  ) => {
    mockRequest = request;
    mockPromiseOptions = options;
    return {
      result:
        mockValidUntil === undefined && !mockHasConfig
          ? undefined
          : {
              basicConfig: {
                stockTradingHours: { US: { validUntil: mockValidUntil } },
              },
            },
      isLoading: false,
      run: mockRun,
    };
  },
}));
jest.mock('./fetchMarketBasicConfigForPlatform', () => ({
  fetchMarketBasicConfigForPlatform: jest.fn(),
}));
beforeEach(() => {
  mockLocale = 'en-US';
  mockValidUntil = undefined;
  mockHasConfig = false;
  mockTimeZone = 'Asia/Shanghai';
  mockPromiseOptions = undefined;
  mockRun.mockClear();
});
afterEach(() => jest.useRealTimers());
it('reports pending immediately for a new uncached locale despite the old loading=false', async () => {
  const { result, rerender } = renderHook(() => useMarketBasicConfig());
  expect(result.current.isLoading).toBe(true);
  await act(async () => {
    await mockRequest();
  });
  expect(result.current.isLoading).toBe(false);
  mockLocale = 'zh-CN';
  rerender();
  expect(result.current.isLoading).toBe(true);
  await act(async () => {
    await mockRequest();
  });
  expect(result.current.isLoading).toBe(false);
});
it('does not settle the new locale when an old request finishes', async () => {
  const { result, rerender } = renderHook(() => useMarketBasicConfig());
  const oldRequest = mockRequest;
  mockLocale = 'zh-CN';
  rerender();
  await act(async () => {
    await oldRequest();
  });
  expect(result.current.isLoading).toBe(true);
});

it('refreshes at the server deadline and retries an expired retained response', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(100_000);
  mockValidUntil = 101;
  const { unmount } = renderHook(() => useMarketBasicConfig());
  await act(async () => jest.advanceTimersByTimeAsync(999));
  expect(mockRun).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTimeAsync(1));
  expect(mockRun).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(mockRun).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(mockRun).toHaveBeenCalledTimes(2);
});

it('caps refresh intervals at the existing one-hour cache lifetime', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(100_000);
  mockValidUntil = 100 + 24 * 60 * 60;
  renderHook(() => useMarketBasicConfig());
  await act(async () => jest.advanceTimersByTimeAsync(60 * 60 * 1000));
  expect(mockRun).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  'retries without US hours and adopts the recovered deadline (config present: %s)',
  async (hasConfig) => {
    jest.useFakeTimers();
    jest.setSystemTime(100_000);
    mockHasConfig = hasConfig;
    const { rerender, unmount } = renderHook(() => useMarketBasicConfig());
    await act(async () => jest.advanceTimersByTimeAsync(60_000));
    expect(mockRun).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTimeAsync(60_000));
    expect(mockRun).toHaveBeenCalledTimes(2);
    mockValidUntil = Date.now() / 1000 + 120;
    rerender();
    await act(async () => jest.advanceTimersByTimeAsync(60_000));
    expect(mockRun).toHaveBeenCalledTimes(2);
    await act(async () => jest.advanceTimersByTimeAsync(60_000));
    expect(mockRun).toHaveBeenCalledTimes(3);
    unmount();
    await act(async () => jest.advanceTimersByTimeAsync(60_000));
    expect(mockRun).toHaveBeenCalledTimes(3);
  },
);

it('does not retry when disabled without configuration', async () => {
  jest.useFakeTimers();
  renderHook(() => useMarketBasicConfig({ enabled: false }));
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(mockRun).not.toHaveBeenCalled();
});

it('invalidates the settled request scope when the device time zone changes', async () => {
  const { result, rerender } = renderHook(() => useMarketBasicConfig());
  await act(async () => mockRequest());
  expect(result.current.isLoading).toBe(false);
  mockTimeZone = 'Etc/UTC';
  rerender();
  expect(result.current.isLoading).toBe(true);
  await act(async () => mockRequest());
  expect(result.current.isLoading).toBe(false);
});

it('throttles focus revalidation to avoid refetching on rapid tab switches', () => {
  renderHook(() => useMarketBasicConfig());
  expect(mockPromiseOptions).toMatchObject({
    revalidateOnFocus: true,
    focusRevalidateMinIntervalMs: 15_000,
  });
});
