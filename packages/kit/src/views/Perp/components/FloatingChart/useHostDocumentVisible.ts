import { useEffect, useState } from 'react';

import {
  getChartVisibilityState,
  onChartVisibilityStateChange,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/chartVisibility';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';

/** Whether the window is on screen, whatever the page shows. */
export function useHostDocumentVisible() {
  const hostDocument = useHostDocument();
  const [isVisible, setIsVisible] = useState(() =>
    getChartVisibilityState(hostDocument),
  );
  useEffect(() => {
    setIsVisible(getChartVisibilityState(hostDocument));
    return onChartVisibilityStateChange(hostDocument, setIsVisible);
  }, [hostDocument]);
  return isVisible;
}
