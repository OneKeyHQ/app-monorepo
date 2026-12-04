import BigNumber from 'bignumber.js';

import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';

export function simpleUsd(value: BigNumber.Value | null | undefined) {
  const number = new BigNumber(value ?? '');
  return number.isFinite()
    ? `${number.lt(0) ? '-' : ''}$${formatLocalizedNumberString(number.abs().toFixed(2))}`
    : '--';
}

export function simplePrice(value: BigNumber.Value | null | undefined) {
  const number = new BigNumber(value ?? '');
  return number.isFinite()
    ? `$${formatLocalizedNumberString(number.precision(6).toFixed())}`
    : '--';
}
