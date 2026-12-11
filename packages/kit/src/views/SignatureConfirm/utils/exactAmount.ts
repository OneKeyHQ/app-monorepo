import BigNumber from 'bignumber.js';

import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';

// An amount a request commits to, written in full: every digit it carries, grouped as the locale writes numbers, never
// rounded and never shortened to a unit (1.23454 stays 1.23454, 1234567.89 is not 1.2346M). What is signed is what is
// shown. A leading plus stays: it says the amount is added to an allowance, not the allowance itself. Text that isn't a
// number, such as Unlimited, passes through.
export function formatExactAmount(value: string) {
  const amount = new BigNumber(value);
  if (!amount.isFinite()) {
    return value;
  }
  const plus = value.trimStart().startsWith('+') ? '+' : '';
  return `${plus}${formatLocalizedNumberString(amount.toFixed())}`;
}
