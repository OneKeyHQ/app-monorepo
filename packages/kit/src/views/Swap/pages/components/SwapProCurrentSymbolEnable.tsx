import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Checkbox } from '@onekeyhq/components';
import { MOBILE_TRADING_FILTER_CHECKBOX_PROPS } from '@onekeyhq/kit/src/components/mobileTradingFilter';
import { useSwapProEnableCurrentSymbolAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ESwapProAnalyticsTab } from '@onekeyhq/shared/types/swap/types';

interface ISwapProCurrentSymbolEnableProps {
  isStock?: boolean;
  analyticsTab?: ESwapProAnalyticsTab;
}

const SwapProCurrentSymbolEnable = ({
  isStock,
  analyticsTab,
}: ISwapProCurrentSymbolEnableProps) => {
  const [swapProEnableCurrentSymbol, setSwapProEnableCurrentSymbol] =
    useSwapProEnableCurrentSymbolAtom();
  const intl = useIntl();
  const toggleSwapProEnableCurrentSymbol = useCallback(() => {
    const enabled = !swapProEnableCurrentSymbol;
    setSwapProEnableCurrentSymbol(enabled);
    if (analyticsTab) {
      defaultLogger.swap.swapPro.swapProCurrentSymbolToggle({
        enabled,
        tab: analyticsTab,
      });
    }
  }, [analyticsTab, setSwapProEnableCurrentSymbol, swapProEnableCurrentSymbol]);
  // Swap & Bridge and Pro share the same "Current tokens" label; only the Stock
  // tab uses its own "Current stock".
  const labelId = isStock
    ? ETranslations.stocks_current_stock
    : ETranslations.swap_current_token;
  return (
    <Checkbox
      {...MOBILE_TRADING_FILTER_CHECKBOX_PROPS}
      testID="swap-toggle-swap-pro-enable-current-symbol-checkbox"
      label={intl.formatMessage({ id: labelId })}
      value={swapProEnableCurrentSymbol}
      onChange={toggleSwapProEnableCurrentSymbol}
      containerProps={{
        ...MOBILE_TRADING_FILTER_CHECKBOX_PROPS.containerProps,
        mt: '$2',
        minHeight: '$10',
      }}
      shouldStopPropagation
    />
  );
};
export default SwapProCurrentSymbolEnable;
