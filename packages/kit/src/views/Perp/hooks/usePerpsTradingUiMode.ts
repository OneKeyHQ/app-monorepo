import { useMedia } from '@onekeyhq/components';
import {
  isPerpsSimpleModeAvailable,
  isPerpsSimpleModeEnabled,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

export { isPerpsSimpleModeAvailable, isPerpsSimpleModeEnabled };

export function usePerpsTradingUiMode(): IPerpsTradingUiMode {
  const { gtMd } = useMedia();
  const [settings] = usePerpsCustomSettingsAtom();
  return isPerpsSimpleModeAvailable(gtMd) &&
    settings.mobileTradingMode === 'simple'
    ? 'simple'
    : 'pro';
}
