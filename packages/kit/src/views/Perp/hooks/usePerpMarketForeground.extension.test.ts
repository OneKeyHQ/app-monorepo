/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import {
  usePerpMarketForeground,
  usePerpNativeMarketForeground,
} from './usePerpMarketForeground';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtension: true, isExtensionUi: true, isNative: false },
}));

// Jest maps @onekeyhq/components to one stub module; use the real signal.
jest.mock('@onekeyhq/components', () =>
  jest.requireActual<typeof import('@onekeyhq/shared/src/utils/appVisibility')>(
    '@onekeyhq/shared/src/utils/appVisibility',
  ),
);

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
}));

describe('usePerpNativeMarketForeground in the extension UI', () => {
  it('keeps a blurred but visible side panel in the foreground', () => {
    const market = renderHook(() => usePerpMarketForeground());
    const nativeOnly = renderHook(() => usePerpNativeMarketForeground());

    act(() => {
      globalThis.dispatchEvent(new Event('blur'));
    });

    expect(document.visibilityState).toBe('visible');
    expect(market.result.current).toBe(false);
    expect(nativeOnly.result.current).toBe(true);
  });
});
