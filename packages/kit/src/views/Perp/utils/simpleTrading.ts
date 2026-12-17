import BigNumber from 'bignumber.js';

import { formatHlPrice } from '@onekeyhq/shared/src/utils/perpsUtils';

import { validateAmountInput } from '../../../utils/validateAmountInput';
import { convertPerpsSizeDisplayValueToToken } from '../components/TradingPanel/inputs/sizeInputConversion';

import { isBelowMinimumOrderValue } from './minimumOrderGuard';

export function validateSimpleAmountInput(
  value: string,
  decimals: number,
  inputUnit: 'token' | 'usd' | 'margin',
  previousValue = '',
) {
  if (!validateAmountInput(value, decimals)) return false;
  if (inputUnit === 'token' || value.split('.')[0].length <= 12) return true;

  // Match Pro's fiat limit while allowing an older oversized draft to be erased.
  return value.length < previousValue.length && previousValue.startsWith(value);
}

export function getSimpleLimitPricePreset(
  price: string,
  szDecimals: number,
  percent: 0 | 1 | 2 | 3,
  side: 'long' | 'short',
) {
  const offset = side === 'short' ? percent : -percent;
  return formatHlPrice(
    new BigNumber(price).times(100 + offset).div(100),
    szDecimals,
  );
}

export type ISimpleOrderError =
  | 'invalidAmount'
  | 'minimumOrderValue'
  | 'insufficientMargin';

export function getSimpleOrderPreview({
  inputAmount,
  inputUnit = 'margin',
  price,
  leverage,
  szDecimals,
  maxSize,
}: {
  inputAmount: string;
  inputUnit?: 'token' | 'usd' | 'margin';
  price: string;
  leverage: number;
  szDecimals: number;
  maxSize: string;
}) {
  const validInput = /^(?:\d+\.?\d*|\.\d+)$/.test(inputAmount);
  let tokenSize = '';
  if (validInput && Number.isFinite(leverage) && leverage > 0) {
    tokenSize =
      inputUnit === 'token'
        ? new BigNumber(inputAmount)
            .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN)
            .toFixed()
        : convertPerpsSizeDisplayValueToToken({
            displayValue: inputAmount,
            inputMode: inputUnit,
            referencePrice: price,
            leverage,
            szDecimals,
          });
  }
  const size = new BigNumber(tokenSize || 0);
  const value = size.times(price);
  let notionalMultiplier: string | number = 1;
  if (inputUnit === 'margin') notionalMultiplier = leverage;
  else if (inputUnit === 'token') notionalMultiplier = price;
  let error: ISimpleOrderError | undefined;
  if (!validInput || new BigNumber(inputAmount).lte(0)) error = 'invalidAmount';
  else if (
    new BigNumber(price).isFinite() &&
    new BigNumber(price).gt(0) &&
    Number.isFinite(leverage) &&
    leverage > 0 &&
    isBelowMinimumOrderValue(
      new BigNumber(inputAmount).times(notionalMultiplier),
    )
  )
    error = 'minimumOrderValue';
  else if (!size.isFinite() || size.lte(0)) error = 'invalidAmount';
  else if (!value.isFinite() || value.lte(0) || isBelowMinimumOrderValue(value))
    error = 'minimumOrderValue';
  else if (!new BigNumber(maxSize).isFinite() || size.gt(maxSize))
    error = 'insufficientMargin';
  return { size, value, error };
}

// Keep decimal entry as text; converting through Number loses a trailing decimal.
export function applySimpleAmountKey(value: string, key: string): string {
  if (key === 'backspace') return value.slice(0, -1);
  if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
  if (!/^[0-9]$/.test(key)) return value;
  return value === '0' ? key : `${value}${key}`;
}
