import { useEffect, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';

import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/components';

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
