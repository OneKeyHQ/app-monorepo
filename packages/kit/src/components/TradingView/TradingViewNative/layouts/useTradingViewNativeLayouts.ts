import {
  useMarketTradingViewLayoutsPersistAtom,
  usePerpsTradingViewLayoutsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITradingViewNativeLayoutNamespace } from '@onekeyhq/shared/types/tradingViewNative';

/** The saved chart layouts of a namespace and which one is open. */
export function useTradingViewNativeLayouts(
  namespace: ITradingViewNativeLayoutNamespace,
) {
  const useLayoutsAtom = {
    market: useMarketTradingViewLayoutsPersistAtom,
    perps: usePerpsTradingViewLayoutsPersistAtom,
  }[namespace];
  return useLayoutsAtom();
}
