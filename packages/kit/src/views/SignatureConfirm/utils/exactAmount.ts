import BigNumber from 'bignumber.js';

import {
  formatLocalizedNumberString,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';

// An allowance, written in full: every digit it carries, grouped as the locale writes numbers, never rounded and never
// shortened to a unit (1.23454 stays 1.23454, 1234567890.5 is not 1.2346B). Its spender can take all of it later, so
// the page shows all of it. A leading plus stays: it says the amount is added to an allowance, not the allowance
// itself. Text that isn't a number, such as Unlimited, passes through. Amounts a transfer moves are written as
// balances are instead (formatHeroAmount).
export function formatExactAmount(value: string) {
  const amount = new BigNumber(value);
  if (!amount.isFinite()) {
    return value;
  }
  const plus = value.trimStart().startsWith('+') ? '+' : '';
  return `${plus}${formatLocalizedNumberString(amount.toFixed())}`;
}

// The new page's leading amount. What a transfer moves reads as a balance does, its leading zeros written out as the
// fee's are (0.00000914, not 0.0₅914): in full, a Max send runs over several lines on a phone, and what is signed is
// the exact amount either way. An allowance is written in full (isExact). Today's page (not a hero) shows the amount
// as it was given.
export function formatHeroAmount(
  value: string,
  isHero?: boolean,
  isExact?: boolean,
) {
  if (!isHero) {
    return value;
  }
  if (isExact) {
    return formatExactAmount(value);
  }
  if (!new BigNumber(value).isFinite()) {
    return value;
  }
  return numberFormat(value, {
    formatter: 'balance',
    formatterOptions: { keepLeadingZero: true },
  });
}
