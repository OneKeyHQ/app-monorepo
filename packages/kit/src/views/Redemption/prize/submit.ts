import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimField,
  IPrizePhoneValue,
  IPrizeSubmitAnswerValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

import { parsePrizePhone } from './phone';

function toSubmitAddress(a: IPrizeAddressValue): IPrizeAddressValue {
  const out: IPrizeAddressValue = {
    country: a.country,
    city: a.city.trim(),
    line1: a.line1.trim(),
  };
  const optional = ['region', 'line2', 'postalCode'] as const;
  optional.forEach((key) => {
    const value = a[key]?.trim();
    if (value) out[key] = value;
  });
  return out;
}

function toSubmitValue(
  field: IPrizeClaimField,
  value: IPrizeAnswers[string],
): IPrizeSubmitAnswerValue | undefined {
  if (value === undefined) return undefined;
  if (field.type === 'checkbox') return value === true;
  if (field.type === 'phone') {
    // E.164; validation has already rejected numbers that do not parse.
    return parsePrizePhone(value as IPrizePhoneValue)?.number;
  }
  if (field.type === 'address') {
    const address = value as IPrizeAddressValue;
    return address.line1.trim() ? toSubmitAddress(address) : undefined;
  }
  // An option goes back exactly as configured; validation matched it as is.
  if (field.type === 'select') return String(value);
  return String(value).trim() || undefined;
}

/** Answers in the shape the submit endpoint takes; empty optionals left out. */
export function toSubmitAnswers(
  fields: IPrizeClaimField[],
  answers: IPrizeAnswers,
): Record<string, IPrizeSubmitAnswerValue> {
  const out: Record<string, IPrizeSubmitAnswerValue> = {};
  fields.forEach((field) => {
    const value = toSubmitValue(field, answers[field.key]);
    if (value !== undefined) out[field.key] = value;
  });
  return out;
}
