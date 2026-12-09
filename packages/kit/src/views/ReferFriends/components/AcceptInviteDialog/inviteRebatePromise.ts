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

export type IShownRateState = {
  postConfig: IInvitePostConfig | undefined;
  // A config arrived after the dialog opened.
  updatedMeanwhile: boolean;
};

export type IShownRateAction =
  | { type: 'updated'; config: IInvitePostConfig }
  // The check of a shown rate after opening; `undefined` when it failed.
  | { type: 'rechecked'; config: IInvitePostConfig | undefined };

// The rate line after the dialog opens. A confirmed answer to the re-check
// arrives as an update like any other, so only a failed or timed-out check
// acts on `rechecked`: a rate the server can no longer confirm is withdrawn,
// like an unknown rate is never shown, unless a newer config arrived first.
export function shownRateReducer(
  state: IShownRateState,
  action: IShownRateAction,
): IShownRateState {
  if (action.type === 'updated') {
    return {
      postConfig: nextShownPostConfig(state.postConfig, action.config),
      updatedMeanwhile: true,
    };
  }
  if (action.config || state.updatedMeanwhile) {
    return state;
  }
  return { ...state, postConfig: undefined };
}
