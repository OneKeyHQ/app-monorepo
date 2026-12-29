import { useEffect, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';

import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// A visible Electron window still shows market data when another app has focus.
const MARKET_VISIBILITY_OPTIONS = { ignoreDesktopFocus: true };

export function usePerpMarketForeground() {
  const isFocused = useIsFocused();
  const [visible, setVisible] = useState(() =>
    getCurrentVisibilityState(MARKET_VISIBILITY_OPTIONS),
  );
  useEffect(() => {
    setVisible(getCurrentVisibilityState(MARKET_VISIBILITY_OPTIONS));
    return onVisibilityStateChange(setVisible, MARKET_VISIBILITY_OPTIONS);
  }, []);
  return isFocused && visible;
}

// For pauses that only save mobile work. A blurred extension side panel or
// web tab can still be on screen, so only native apps report hidden here.
export function usePerpNativeMarketForeground() {
  const foreground = usePerpMarketForeground();
  return !platformEnv.isNative || foreground;
}
