/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useRecoveryPhraseProtected } from './useRecoveryPhraseProtected.desktop';

describe('useRecoveryPhraseProtected.desktop', () => {
  const originalDesktopApiProxy = globalThis.desktopApiProxy;
  const originalIsDesktopLinux = platformEnv.isDesktopLinux;

  afterEach(() => {
    globalThis.desktopApiProxy = originalDesktopApiProxy;
    Object.assign(platformEnv, { isDesktopLinux: originalIsDesktopLinux });
  });

  it('reports pending synchronously on false -> true transition before setContentProtection resolves, then active', async () => {
    Object.assign(platformEnv, { isDesktopLinux: false });
    let resolveProtection: (() => void) | undefined;
    const setContentProtection = jest.fn(
      (enabled: boolean) =>
        new Promise<void>((resolve) => {
          if (enabled) {
            resolveProtection = resolve;
          } else {
            resolve();
          }
        }),
    );
    globalThis.desktopApiProxy = {
      security: { setContentProtection },
    } as unknown as typeof globalThis.desktopApiProxy;

    const observedStatuses: string[] = [];
    const { result, rerender, unmount } = renderHook(
      ({ enabled }: { enabled: boolean }) => {
        const res = useRecoveryPhraseProtected({ enabled });
        observedStatuses.push(res.status);
        return res;
      },
      { initialProps: { enabled: false } },
    );

    expect(result.current.status).toBe('idle');

    // Flip enabled false -> true: every render before resolution MUST report 'pending', never 'idle' or 'active'.
    rerender({ enabled: true });
    expect(result.current.status).toBe('pending');
    expect(observedStatuses[0]).toBe('idle');
    expect(observedStatuses.length).toBeGreaterThanOrEqual(2);
    expect(observedStatuses.slice(1).every((s) => s === 'pending')).toBe(true);
    expect(setContentProtection).toHaveBeenCalledWith(true);

    await act(async () => {
      resolveProtection?.();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('active');

    unmount();
    expect(setContentProtection).toHaveBeenCalledWith(false);
  });

  it('reports failed when setContentProtection(true) rejects', async () => {
    Object.assign(platformEnv, { isDesktopLinux: false });
    const setContentProtection = jest.fn((enabled: boolean) =>
      enabled
        ? Promise.reject(
            Object.assign(Object.create(Error.prototype) as Error, {
              message: 'Window unavailable',
            }),
          )
        : Promise.resolve(),
    );
    globalThis.desktopApiProxy = {
      security: { setContentProtection },
    } as unknown as typeof globalThis.desktopApiProxy;

    const { result, unmount } = renderHook(() =>
      useRecoveryPhraseProtected({ enabled: true }),
    );
    expect(result.current.status).toBe('pending');

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('failed');

    unmount();
  });

  it('reports unsupported on Linux desktop where Electron setContentProtection is a no-op', () => {
    Object.assign(platformEnv, { isDesktopLinux: true });
    const setContentProtection = jest.fn(async () => undefined);
    globalThis.desktopApiProxy = {
      security: { setContentProtection },
    } as unknown as typeof globalThis.desktopApiProxy;

    const { result, unmount } = renderHook(() =>
      useRecoveryPhraseProtected({ enabled: true }),
    );

    expect(result.current.status).toBe('unsupported');
    expect(setContentProtection).not.toHaveBeenCalled();

    unmount();
  });
});
