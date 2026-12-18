import BigNumber from 'bignumber.js';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { ITradingKeypadShortcut } from './tradingKeypad';
import type { IntlShape } from 'react-intl';

export const MINIMUM_ACTION_TEST_ID = 'perp-size-input-minimum-action';

type ISizeShortcutOptions = {
  intl: IntlShape;
  onPercent?: (percent: number) => void;
} & (
  | { onMinimum?: () => void }
  | {
      maxAmount: BigNumber;
      decimals: number | undefined;
      onAmountChange: (value: string) => void;
    }
);

export function getSizeKeypadShortcuts(
  options: ISizeShortcutOptions,
): ITradingKeypadShortcut[] {
  const { intl, onPercent } = options;
  const minimumLabel = intl.formatMessage({
    id: ETranslations.dexmarket_custom_filters_min,
  });

  // Opening orders already calculate their minimum in the active input unit.
  // For a reduction or margin adjustment the minimum is one lot or one cent.
  const minimum =
    'maxAmount' in options &&
    options.decimals !== undefined &&
    options.maxAmount.isFinite()
      ? new BigNumber(1).shiftedBy(-options.decimals)
      : undefined;

  const getAction = (percent?: number) => {
    if (!('maxAmount' in options)) {
      if (percent === undefined) return options.onMinimum;
      return onPercent ? () => onPercent(percent) : undefined;
    }

    const { maxAmount, decimals, onAmountChange } = options;
    if (!minimum || decimals === undefined || maxAmount.lt(minimum))
      return undefined;
    if (percent === undefined) return () => onAmountChange(minimum.toFixed());

    const amount = maxAmount.multipliedBy(percent).shiftedBy(-2);
    if (amount.lt(minimum)) return undefined;
    // Keep position sliders in sync. Margin has no slider.
    return onPercent
      ? () => onPercent(percent)
      : () => onAmountChange(amount.toFixed(decimals, BigNumber.ROUND_DOWN));
  };

  return [undefined, 25, 50, 100].map((percent) => {
    const action = getAction(percent);
    return {
      testID:
        percent === undefined
          ? MINIMUM_ACTION_TEST_ID
          : `perp-size-input-percent-${percent}`,
      label: percent === undefined ? minimumLabel : `${percent}%`,
      disabled: !action,
      onPress: () => action?.(),
    };
  });
}
