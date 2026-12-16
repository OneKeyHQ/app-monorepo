import { getPerpsTradingUiMode } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

export function usePerpsTradingUiMode(): IPerpsTradingUiMode {
  const [settings] = usePerpsCustomSettingsAtom();
  return getPerpsTradingUiMode(settings.mobileTradingMode);
}
