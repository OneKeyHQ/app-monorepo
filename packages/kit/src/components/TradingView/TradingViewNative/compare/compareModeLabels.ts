import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { ITradingViewNativeCompareMode } from './types';
import type { IntlShape } from 'react-intl';

/** The ways to show a compared symbol, in TradingView's order. */
export const TRADING_VIEW_NATIVE_COMPARE_MODES: readonly ITradingViewNativeCompareMode[] =
  ['percent', 'priceScale', 'pane'];

export function getTradingViewNativeCompareModeLabel(
  intl: IntlShape,
  mode: ITradingViewNativeCompareMode,
) {
  if (mode === 'priceScale') {
    return intl.formatMessage({
      id: ETranslations.market_chart_compare_new_price_scale__action,
    });
  }
  if (mode === 'pane') {
    return intl.formatMessage({
      id: ETranslations.market_chart_compare_new_pane__action,
    });
  }
  return intl.formatMessage({
    id: ETranslations.market_chart_compare_same_percent_scale__action,
  });
}
