/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useTradingViewUrl } from './useTradingViewUrl';

jest.mock('expo-localization', () => ({
  useCalendars: () => [{ timeZone: 'UTC' }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false, settings: {} }],
}));
jest.mock('../../../hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isNative: false, appPlatform: 'desktop' },
}));

const params = (url: string) => new URL(url).searchParams;

describe('the TradingView address in the desktop app', () => {
  it('keeps one address for its web view, whose theme changes in place', () => {
    const { result, rerender } = renderHook(
      ({ theme }) => useTradingViewUrl({ theme }),
      { initialProps: { theme: 'light' as 'light' | 'dark' } },
    );
    expect(params(result.current.finalUrl).get('platform')).toBe('desktop');
    const first = result.current.finalUrl;
    rerender({ theme: 'dark' });
    expect(result.current.finalUrl).toBe(first);
  });

  it('gives a plain frame the address of the web, theme included', () => {
    const { result, rerender } = renderHook(
      ({ theme }) => useTradingViewUrl({ theme, webFrame: true }),
      { initialProps: { theme: 'light' as 'light' | 'dark' } },
    );
    expect(params(result.current.finalUrl).get('platform')).toBe('web');
    expect(params(result.current.finalUrl).get('theme')).toBe('light');
    // The frame takes no script from the app: a new theme is a new address.
    rerender({ theme: 'dark' });
    expect(params(result.current.finalUrl).get('theme')).toBe('dark');
  });
});
