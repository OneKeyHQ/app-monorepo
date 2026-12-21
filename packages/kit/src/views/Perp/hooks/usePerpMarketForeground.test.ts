/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import { usePerpMarketForeground } from './usePerpMarketForeground';

let mockIsScreenFocused = true;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

// Jest maps @onekeyhq/components to one stub module; use the real signal.
jest.mock('@onekeyhq/components', () =>
  jest.requireActual<typeof import('@onekeyhq/shared/src/utils/appVisibility')>(
    '@onekeyhq/shared/src/utils/appVisibility',
  ),
);

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsScreenFocused,
}));

describe('usePerpMarketForeground in the desktop renderer', () => {
  const originalDesktopApi = globalThis.desktopApi;
  const appStateListeners = new Set<(state: unknown) => void>();
  let documentVisibilityState: DocumentVisibilityState = 'visible';

  function setDocumentVisibility(state: DocumentVisibilityState) {
    documentVisibilityState = state;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  beforeAll(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => documentVisibilityState,
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });

  beforeEach(() => {
    mockIsScreenFocused = true;
    documentVisibilityState = 'visible';
    appStateListeners.clear();
    globalThis.desktopApi = {
      isFocused: () => false,
      onAppState: (listener: (state: unknown) => void) => {
        appStateListeners.add(listener);
        return () => {
          appStateListeners.delete(listener);
        };
      },
    } as unknown as typeof globalThis.desktopApi;
  });

  afterEach(() => {
    globalThis.desktopApi = originalDesktopApi;
  });

  it('stays in the foreground while the window is shown without focus', () => {
    const { result } = renderHook(() => usePerpMarketForeground());
    expect(result.current).toBe(true);

    act(() => appStateListeners.forEach((listener) => listener('blur')));
    expect(result.current).toBe(true);
  });

  it('leaves the foreground while the window is hidden', () => {
    const { result } = renderHook(() => usePerpMarketForeground());

    setDocumentVisibility('hidden');
    expect(result.current).toBe(false);

    setDocumentVisibility('visible');
    expect(result.current).toBe(true);
  });

  it('leaves the foreground while another screen covers Perps', () => {
    mockIsScreenFocused = false;
    const { result } = renderHook(() => usePerpMarketForeground());
    expect(result.current).toBe(false);
  });
});
