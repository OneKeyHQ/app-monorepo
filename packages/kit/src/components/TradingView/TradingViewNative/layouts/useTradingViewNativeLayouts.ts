import { useEffect } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useMarketTradingViewLayoutsAtom,
  usePerpsTradingViewLayoutsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITradingViewNativeLayoutNamespace } from '@onekeyhq/shared/types/tradingViewNative';

// Layouts are managed in the desktop layouts of Perps and Market, which
// iOS/Android never show: their charts stay on the default layout without
// opening the layout stores.
const HAS_SAVED_LAYOUTS = !platformEnv.isNative;

/**
 * The saved chart layouts of a namespace and which one is open, as stored:
 * read them through `normalizeTradingViewNativeLayouts`. They are read from
 * storage on first use; `loaded` stays false until then. Without a namespace,
 * e.g. on Swap, there are none.
 */
export function useTradingViewNativeLayouts(
  namespace: ITradingViewNativeLayoutNamespace | undefined,
) {
  // Every chart calls the same hooks; without a namespace Market's list is
  // read but not used.
  const useLayoutsAtom = {
    market: useMarketTradingViewLayoutsAtom,
    perps: usePerpsTradingViewLayoutsAtom,
  }[namespace ?? 'market'];
  const [storedLayouts, setStoredLayouts] = useLayoutsAtom();
  const loaded = !namespace || !HAS_SAVED_LAYOUTS || storedLayouts !== null;
  useEffect(() => {
    if (namespace && !loaded) {
      void backgroundApiProxy.serviceTradingViewNativeLayouts
        .loadLayouts(namespace)
        .catch(() => undefined);
    }
  }, [loaded, namespace]);
  return { loaded, storedLayouts, setStoredLayouts };
}
