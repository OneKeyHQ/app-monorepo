import { useEffect, useState } from 'react';

import { useIsWebHorizontalLayout, useMedia } from '@onekeyhq/components';
import type { IEarnAnalyticsLayout } from '@onekeyhq/shared/src/logger/scopes/staking/scenes/page';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const EARN_NARROW_WEB_MEDIA_QUERY = '(max-width: 767px)';

export function isEarnNarrowWebViewport(): boolean {
  return Boolean(globalThis.matchMedia?.(EARN_NARROW_WEB_MEDIA_QUERY)?.matches);
}

// The DeFi desktop design applies on every non-native platform at 768 px and
// wider: Electron, web, and the extension's expand tab or a wide side panel.
// Native and narrower windows follow the phone design.
export function useIsEarnDesktopDesign(): boolean {
  return useIsWebHorizontalLayout();
}

// Electron keeps its account readers mounted across the phone breakpoint.
// Product catalogs and navigation still follow the rendered layout.
export function usesDesktopEarnReads(wide: boolean): boolean {
  return wide || Boolean(platformEnv.isDesktop);
}

// Inside desktop-design windows, offers or markets sit beside the form from
// 1024 px.
export function useIsEarnWindowColumns(): boolean {
  const { gtLg } = useMedia();
  return isEarnDesktopDesignPlatform() && gtLg;
}

// Desktop-design rules that do not depend on width: window routing and sizes,
// done views, title-bar History, copy. Read at call time so tests can toggle
// platformEnv.isNative.
export function isEarnDesktopDesignPlatform(): boolean {
  return !platformEnv.isNative;
}

// Non-native at 768 px and wider, without requiring @onekeyhq/components layout
// hooks in non-component helpers or lightweight component unit tests.
export function isEarnWideDesktopDesign(): boolean {
  return isEarnDesktopDesignPlatform() && !isEarnNarrowWebViewport();
}

export function useIsEarnWideDesktop(): boolean {
  const [isNarrow, setIsNarrow] = useState(isEarnNarrowWebViewport);
  useEffect(() => {
    if (platformEnv.isNative || typeof globalThis.matchMedia !== 'function') {
      setIsNarrow(false);
      return undefined;
    }
    const mediaQuery = globalThis.matchMedia(EARN_NARROW_WEB_MEDIA_QUERY);
    setIsNarrow(mediaQuery.matches);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsNarrow(event.matches);
    };
    mediaQuery.addEventListener?.('change', handleChange);
    return () => {
      mediaQuery.removeEventListener?.('change', handleChange);
    };
  }, []);
  return isEarnDesktopDesignPlatform() && !isNarrow;
}

// The design an Earn funnel event happened in, for its layout field: callers
// pass useIsEarnDesktopDesign(), so a non-native window below 768 px reports
// the phone design it shows
export function getEarnAnalyticsLayout(
  isEarnDesktopDesign: boolean,
): IEarnAnalyticsLayout {
  return isEarnDesktopDesign ? 'D' : 'P';
}
