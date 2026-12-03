import { act, renderHook, waitFor } from '@testing-library/react-native';

import { usePrivacyRegionCheck } from './usePrivacyRegionCheck';

const mockCheckMainlandIp = jest.fn<Promise<boolean>, []>();

jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: jest.requireActual(
    '../../../components/src/hooks/useDeferredPromise',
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

  it('checks again before an action while online and preserves an allowed quote epoch', async () => {
    const actionCheck = Promise.withResolvers<boolean>();
    check.mockResolvedValueOnce(false).mockReturnValueOnce(actionCheck.promise);
    const { result } = renderHook(() => usePrivacyRegionCheck(true));
    await waitFor(() => expect(result.current.status).toBe('allowed'));
    const allowedCheckId = result.current.allowedCheckId;

    let decision:
      | ReturnType<typeof result.current.checkBeforeAction>
      | undefined;
    act(() => {
      decision = result.current.checkBeforeAction();
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.allowedCheckId).toBe(allowedCheckId);

    await act(async () => {
      actionCheck.resolve(false);
      await expect(decision).resolves.toBe('allowed');
      expect(result.current.isActionAllowed(allowedCheckId)).toBe(true);
    });
    expect(result.current.isBlocked).toBe(false);
    expect(result.current.allowedCheckId).toBe(allowedCheckId);
  });

  it('publishes a newly restricted action result and creates another quote epoch after recovery', async () => {
    check
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const { result } = renderHook(() => usePrivacyRegionCheck(true));
    await waitFor(() => expect(result.current.status).toBe('allowed'));
    const allowedCheckId = result.current.allowedCheckId;

    await act(async () => {
      await expect(result.current.checkBeforeAction()).resolves.toBe(
        'restricted',
      );
      expect(result.current.isActionAllowed(allowedCheckId)).toBe(false);
    });
    expect(result.current.status).toBe('restricted');
    expect(result.current.allowedCheckId).toBeUndefined();

    await act(() => result.current.redetect());
    expect(result.current.status).toBe('allowed');
    expect(result.current.allowedCheckId).toBeDefined();
    expect(result.current.allowedCheckId).not.toBe(allowedCheckId);
  });

  it('checks live action eligibility while preserving the quote during redetection', async () => {
    const redetect = Promise.withResolvers<boolean>();
    check
      .mockResolvedValueOnce(false)
      .mockReturnValueOnce(redetect.promise)
      .mockResolvedValueOnce(false);
    const { result } = renderHook(() => usePrivacyRegionCheck(true));
    await waitFor(() => expect(result.current.status).toBe('allowed'));
    const { allowedCheckId, getPendingCheck, isActionAllowed } = result.current;
    expect(isActionAllowed(allowedCheckId)).toBe(true);
    expect(getPendingCheck()).toBeUndefined();

    await act(async () => {
      const pendingRedetect = result.current.redetect();
      expect(isActionAllowed(allowedCheckId)).toBe(false);
      const pendingCheck = getPendingCheck();
      redetect.resolve(true);
      await expect(pendingCheck).resolves.toBe('restricted');
      await pendingRedetect;
      expect(isActionAllowed(allowedCheckId)).toBe(false);
      expect(getPendingCheck()).toBeUndefined();

      await result.current.redetect();
      expect(isActionAllowed(allowedCheckId)).toBe(false);
    });

    expect(result.current.status).toBe('allowed');
    expect(isActionAllowed(result.current.allowedCheckId)).toBe(true);
  });

  it('an action starts a new check and ignores the earlier background response', async () => {
    const backgroundCheck = Promise.withResolvers<boolean>();
    check
      .mockReturnValueOnce(backgroundCheck.promise)
      .mockResolvedValueOnce(true);
    const { result } = renderHook(() => usePrivacyRegionCheck(true));
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));

    await act(async () => {
      await expect(result.current.checkBeforeAction()).resolves.toBe(
        'restricted',
      );
      backgroundCheck.resolve(false);
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('restricted');
  });

  it('discards a late action verdict after leaving privacy mode', async () => {
    const actionCheck = Promise.withResolvers<boolean>();
    check.mockResolvedValueOnce(false).mockReturnValueOnce(actionCheck.promise);
    const { result, rerender } = renderHook(
      (enabled: boolean) => usePrivacyRegionCheck(enabled),
      { initialProps: true },
    );
    await waitFor(() => expect(result.current.status).toBe('allowed'));

    let decision:
      | ReturnType<typeof result.current.checkBeforeAction>
      | undefined;
    act(() => {
      decision = result.current.checkBeforeAction();
    });
    rerender(false);
    await act(async () => {
      actionCheck.resolve(false);
      await expect(decision).resolves.toBeUndefined();
    });
    expect(result.current.allowedCheckId).toBeUndefined();
    expect(result.current.isBlocked).toBe(false);
  });
});
