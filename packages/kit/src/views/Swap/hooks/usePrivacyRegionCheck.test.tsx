import { act, renderHook, waitFor } from '@testing-library/react-native';

import { usePrivacyRegionCheck } from './usePrivacyRegionCheck';

const mockCheckMainlandIp = jest.fn<Promise<boolean>, []>();

jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: jest.requireActual(
    '../../../../../components/src/hooks/useDeferredPromise',
  ).useDeferredPromise,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceSwap: { checkMainlandIp: () => mockCheckMainlandIp() } },
}));

describe('usePrivacyRegionCheck', () => {
  const check = mockCheckMainlandIp;

  beforeEach(() => check.mockReset());

  it('checks only for privacy mode and replaces the verdict on redetect and re-entry', async () => {
    check
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { result, rerender } = renderHook(
      (enabled: boolean) => usePrivacyRegionCheck(enabled),
      { initialProps: false },
    );
    expect(check).not.toHaveBeenCalled();

    rerender(true);
    expect(result.current.isBlocked).toBe(true);
    await waitFor(() => expect(result.current.status).toBe('restricted'));

    await act(() => result.current.redetect());
    expect(result.current.status).toBe('allowed');
    expect(result.current.isBlocked).toBe(false);
    expect(result.current.allowedCheckId).toBeDefined();

    rerender(false);
    expect(result.current.isBlocked).toBe(false);
    expect(result.current.status).toBeUndefined();
    expect(check).toHaveBeenCalledTimes(2);

    rerender(true);
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.allowedCheckId).toBeUndefined();
    await waitFor(() => expect(result.current.status).toBe('restricted'));
  });

  it('keeps a failure distinct from a restricted region and drops it after a successful retry', async () => {
    const retry = Promise.withResolvers<boolean>();
    check
      .mockRejectedValueOnce(new Error('Timeout'))
      .mockReturnValueOnce(retry.promise);
    const { result } = renderHook(() => usePrivacyRegionCheck(true));

    await waitFor(() => expect(result.current.status).toBe('failed'));
    expect(result.current.isBlocked).toBe(true);

    act(() => {
      void result.current.redetect();
    });
    expect(result.current.isChecking).toBe(true);
    expect(result.current.status).toBe('failed');

    await act(async () => retry.resolve(false));
    expect(result.current.status).toBe('allowed');
    expect(result.current.isBlocked).toBe(false);
  });

  it('ignores an older allowed response after leaving and reopening privacy mode', async () => {
    const stale = Promise.withResolvers<boolean>();
    check.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(true);
    const { result, rerender } = renderHook(
      (enabled: boolean) => usePrivacyRegionCheck(enabled),
      { initialProps: true },
    );
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    rerender(false);
    rerender(true);
    await waitFor(() => expect(result.current.status).toBe('restricted'));

    await act(async () => stale.resolve(false));
    expect(result.current.status).toBe('restricted');
    expect(result.current.allowedCheckId).toBeUndefined();
  });
});
