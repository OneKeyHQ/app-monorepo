import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

// The server words a fixed-rate offer's maturity in English ("30 Nov 2027")
// whatever the app's language. Read back as the calendar day it names, it is
// shown as the app shows a date (the details page's maturity too); any other
// wording is shown as sent.
export function formatEarnMaturity(maturity: string, locale?: ILocaleSymbol) {
  const match = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(maturity.trim());
  if (!match) {
    return maturity;
  }
  const [, dayText, monthText, yearText] = match;
  const month = MONTHS.indexOf(monthText.toLowerCase());
  const day = Number(dayText);
  const date = new Date(Number(yearText), month, day);
  if (month < 0 || date.getMonth() !== month || date.getDate() !== day) {
    return maturity;
  }
  return formatDate(date, { hideTimeForever: true, locale });
}
