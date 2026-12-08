import type { IInvitePostConfig } from '@onekeyhq/shared/src/referralCode/type';

import {
  getInviteeDiscountToPromise,
  nextShownPostConfig,
} from './inviteRebatePromise';

function config(amount: number, unit = '%') {
  return { inviteeDiscount: { amount, unit } } as IInvitePostConfig;
}

describe('getInviteeDiscountToPromise', () => {
  it('promises only a positive rate with a unit', () => {
    expect(getInviteeDiscountToPromise(config(10))).toEqual({
      amount: 10,
      unit: '%',
    });
    expect(getInviteeDiscountToPromise(config(0))).toBeUndefined();
    expect(getInviteeDiscountToPromise(config(10, ''))).toBeUndefined();
    expect(getInviteeDiscountToPromise(undefined)).toBeUndefined();
    // Malformed payloads would make the formatter fall back to its default.
    expect(
      getInviteeDiscountToPromise(config(Number.POSITIVE_INFINITY)),
    ).toBeUndefined();
    expect(
      getInviteeDiscountToPromise({
        inviteeDiscount: { amount: 10, unit: 1 },
      } as unknown as IInvitePostConfig),
    ).toBeUndefined();
  });
});

// OK-68798: the line is decided at open and never pushes the button down.
describe('nextShownPostConfig', () => {
  it('withdraws a shown rate the server has paused', () => {
    expect(nextShownPostConfig(config(10), config(0))).toEqual(config(0));
  });

  it('follows a changed rate while the line is shown', () => {
    expect(nextShownPostConfig(config(10), config(8))).toEqual(config(8));
  });

  it('never adds the line after the dialog opened without one', () => {
    expect(nextShownPostConfig(undefined, config(10))).toBeUndefined();
    expect(nextShownPostConfig(config(0), config(10))).toEqual(config(0));
  });
});
