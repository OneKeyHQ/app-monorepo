import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import {
  formatReserveRate,
  getReserveActionPlacement,
  getReserveActionWindow,
  getReserveFootButtons,
  getReserveFootSide,
  getReserveRailSides,
  getReserveSideButtons,
} from './reserveFormSides';

const nothingHeld = {
  hasSupplied: false,
  hasBorrowed: false,
  canBorrow: true,
  isNativeActionUnsupported: false,
};

describe('getReserveSideButtons', () => {
  it('offers the side alone where the account holds none of it', () => {
    expect(
      getReserveSideButtons({
        ...nothingHeld,
        side: 'supply',
        primarySide: 'supply',
      }),
    ).toEqual({
      side: 'supply',
      exit: undefined,
      main: { action: 'supply', isPrimary: true, isDisabled: false },
    });
  });

  it('adds Withdraw beside Supply for a supplier, Repay beside Borrow for a borrower', () => {
    const held = { ...nothingHeld, hasSupplied: true, hasBorrowed: true };
    expect(
      getReserveSideButtons({ ...held, side: 'supply', primarySide: 'borrow' }),
    ).toEqual({
      side: 'supply',
      exit: { action: 'withdraw', isPrimary: false, isDisabled: false },
      main: { action: 'supply', isPrimary: false, isDisabled: false },
    });
    expect(
      getReserveSideButtons({ ...held, side: 'borrow', primarySide: 'borrow' }),
    ).toEqual({
      side: 'borrow',
      exit: { action: 'repay', isPrimary: false, isDisabled: false },
      main: { action: 'borrow', isPrimary: true, isDisabled: false },
    });
  });

  it('keeps Repay for a debt the reserve no longer lends more of, Borrow off', () => {
    expect(
      getReserveSideButtons({
        ...nothingHeld,
        hasBorrowed: true,
        canBorrow: false,
        side: 'borrow',
        primarySide: 'supply',
      }),
    ).toEqual({
      side: 'borrow',
      exit: { action: 'repay', isPrimary: false, isDisabled: false },
      main: { action: 'borrow', isPrimary: false, isDisabled: true },
    });
  });

  it('turns every button off for an Aave native reserve without gateway support', () => {
    const sides = getReserveRailSides({
      ...nothingHeld,
      hasSupplied: true,
      hasBorrowed: true,
      isNativeActionUnsupported: true,
      primarySide: 'supply',
    });
    sides.forEach((side) => {
      expect(side.main.isDisabled).toBe(true);
      expect(side.exit?.isDisabled).toBe(true);
    });
  });
});

describe('getReserveRailSides', () => {
  it('shows both sides, the side the page was opened for filled (Earn: Supply)', () => {
    const sides = getReserveRailSides({
      ...nothingHeld,
      primarySide: 'supply',
    });
    expect(sides.map((side) => side.side)).toEqual(['supply', 'borrow']);
    expect(sides.map((side) => side.main.isPrimary)).toEqual([true, false]);
  });

  it('fills Borrow where Loans opened the page', () => {
    const sides = getReserveRailSides({
      ...nothingHeld,
      hasSupplied: true,
      primarySide: 'borrow',
    });
    expect(sides.map((side) => side.main.isPrimary)).toEqual([false, true]);
    expect(sides[0].exit?.action).toBe('withdraw');
    expect(sides[1].exit).toBeUndefined();
  });
});

describe('getReserveFootSide', () => {
  it('follows the info tab, and keeps the last one on More', () => {
    expect(getReserveFootSide({ tab: 'supply', lastSide: 'borrow' })).toBe(
      'supply',
    );
    expect(getReserveFootSide({ tab: 'borrow', lastSide: 'supply' })).toBe(
      'borrow',
    );
    expect(getReserveFootSide({ tab: 'more', lastSide: 'borrow' })).toBe(
      'borrow',
    );
  });
});

describe('getReserveFootButtons', () => {
  it('holds Supply alone on Supply info for an account that supplies nothing (P296)', () => {
    expect(
      getReserveFootButtons({
        ...nothingHeld,
        tab: 'supply',
        lastSide: 'supply',
      }),
    ).toEqual({
      side: 'supply',
      exit: undefined,
      main: { action: 'supply', isPrimary: true, isDisabled: false },
    });
  });

  it('holds Withdraw beside Supply for a supplier (P295)', () => {
    const foot = getReserveFootButtons({
      ...nothingHeld,
      hasSupplied: true,
      tab: 'supply',
      lastSide: 'supply',
    });
    expect(foot.exit).toEqual({
      action: 'withdraw',
      isPrimary: false,
      isDisabled: false,
    });
    expect(foot.main.isPrimary).toBe(true);
  });

  it('holds Borrow on Borrow info, its own action filled (P293)', () => {
    const foot = getReserveFootButtons({
      ...nothingHeld,
      tab: 'borrow',
      lastSide: 'supply',
    });
    expect(foot.main).toEqual({
      action: 'borrow',
      isPrimary: true,
      isDisabled: false,
    });
    expect(foot.exit).toBeUndefined();
  });
});

describe('getReserveActionWindow', () => {
  it('opens one action per window', () => {
    expect(getReserveActionWindow('supply')).toEqual({
      type: EManagePositionType.Supply,
      depositOnly: true,
    });
    expect(getReserveActionWindow('withdraw')).toEqual({
      type: EManagePositionType.Withdraw,
      withdrawOnly: true,
    });
    expect(getReserveActionWindow('repay')).toEqual({
      type: EManagePositionType.Repay,
      withdrawOnly: true,
    });
  });
});

describe('formatReserveRate', () => {
  it('writes a rate with two decimals, and a dash for none', () => {
    expect(formatReserveRate('2.6912')).toBe('2.69%');
    expect(formatReserveRate('3.87%')).toBe('3.87%');
    expect(formatReserveRate('0')).toBe('0.00%');
    expect(formatReserveRate(undefined)).toBe('–');
    expect(formatReserveRate('')).toBe('–');
  });
});

describe('getReserveActionPlacement', () => {
  const standalone = {
    hasDetails: true,
    isModalPage: false,
    isFromLoans: false,
  };

  it('gives the page on its own its foot and its rail (P293, P295, P296)', () => {
    expect(getReserveActionPlacement(standalone)).toEqual({
      showsRail: true,
      showsFoot: true,
    });
  });

  it('reads only inside a sheet or a window: no foot, no rail (P290-P292)', () => {
    expect(
      getReserveActionPlacement({ ...standalone, isModalPage: true }),
    ).toEqual({ showsRail: false, showsFoot: false });
    expect(
      getReserveActionPlacement({
        ...standalone,
        isModalPage: true,
        isFromLoans: true,
      }),
    ).toEqual({ showsRail: false, showsFoot: false });
  });

  it('keeps the wide rail but no narrow foot where the Loans window opened it (D360)', () => {
    expect(
      getReserveActionPlacement({ ...standalone, isFromLoans: true }),
    ).toEqual({ showsRail: true, showsFoot: false });
  });

  it('offers nothing until the reserve is in', () => {
    expect(
      getReserveActionPlacement({ ...standalone, hasDetails: false }),
    ).toEqual({ showsRail: false, showsFoot: false });
  });
});
