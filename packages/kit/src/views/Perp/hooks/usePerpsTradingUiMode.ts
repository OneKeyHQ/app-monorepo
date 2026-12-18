import { useEffect, useState } from 'react';

import { getPerpsTradingUiMode } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import {
  perpsCustomSettingsAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

export function usePerpsTradingUiMode(): IPerpsTradingUiMode {
  const [settings] = usePerpsCustomSettingsAtom();
  return getPerpsTradingUiMode(settings.mobileTradingMode);
}

// Undefined until the saved mode has been read, for pages that would otherwise
// show the professional mode first.
export function usePerpsSavedTradingUiMode(): IPerpsTradingUiMode | undefined {
  const mode = usePerpsTradingUiMode();
  const [hydrated, setHydrated] = useState(
    () => globalJotaiStorageReadyHandler.isReady,
  );
  useEffect(() => {
    if (hydrated) return;
    let active = true;
    void perpsCustomSettingsAtom.ready().then(() => {
      if (active) setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [hydrated]);
  return hydrated ? mode : undefined;
}
