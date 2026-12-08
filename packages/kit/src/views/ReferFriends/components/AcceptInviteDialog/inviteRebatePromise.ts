import type { IInvitePostConfig } from '@onekeyhq/shared/src/referralCode/type';

type IInviteeDiscount = NonNullable<IInvitePostConfig['inviteeDiscount']>;

// Only a positive rate with a unit is a promise: zero means the rebate is
// paused, and an unknown rate must not fall back to a default.
export function getInviteeDiscountToPromise(
  postConfig: IInvitePostConfig | undefined,
): IInviteeDiscount | undefined {
  const discount = postConfig?.inviteeDiscount;
  // Mirrors what the formatter accepts, so it never falls back to its
  // default rate text.
  if (
    typeof discount?.amount === 'number' &&
    Number.isFinite(discount.amount) &&
    discount.amount > 0 &&
    typeof discount.unit === 'string' &&
    discount.unit.length > 0
  ) {
    return discount;
  }
  return undefined;
}

// The rebate line is decided when the dialog opens. A later config may
// change or withdraw a line already shown (the server paused it), but never
// adds one: it would push the accept button down under the user's finger.
export function nextShownPostConfig(
  shown: IInvitePostConfig | undefined,
  incoming: IInvitePostConfig,
): IInvitePostConfig | undefined {
  return getInviteeDiscountToPromise(shown) ? incoming : shown;
}

// The check of a shown rate after the dialog opens. A confirmed answer
// arrives as a config refresh like any other (see `nextShownPostConfig`), so
// only a failed or timed-out check acts here: a rate the server can no longer
// confirm is withdrawn, like an unknown rate is never shown, unless a newer
// config arrived meanwhile.
export function nextShownPostConfigAfterRecheck(
  shown: IInvitePostConfig | undefined,
  {
    rechecked,
    updatedMeanwhile,
  }: { rechecked: IInvitePostConfig | undefined; updatedMeanwhile: boolean },
): IInvitePostConfig | undefined {
  return rechecked || updatedMeanwhile ? shown : undefined;
}
