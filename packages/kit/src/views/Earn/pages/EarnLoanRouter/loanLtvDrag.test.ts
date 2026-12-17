import {
  getLoanLtvAtTrackX,
  getLoanLtvLabelLeft,
  getLoanLtvTrackX,
} from './loanLtvDrag';

// A 318 pt bar whose thumb (22 pt) stops half its width from each end: 296
// pt of travel
const TRACK = { width: 318, inset: 11 };

describe('getLoanLtvAtTrackX', () => {
  it('maps the thumb travel to 0 to 100% in whole percents', () => {
    expect(getLoanLtvAtTrackX({ x: 11, ...TRACK, lower: 0, upper: 1 })).toBe(0);
    expect(
      getLoanLtvAtTrackX({ x: 11 + 148, ...TRACK, lower: 0, upper: 1 }),
    ).toBe(0.5);
    expect(getLoanLtvAtTrackX({ x: 307, ...TRACK, lower: 0, upper: 1 })).toBe(
      1,
    );
    // 37.4% of the travel lands on 37%, 37.6% on 38%
    expect(
      getLoanLtvAtTrackX({
        x: 11 + 296 * 0.374,
        ...TRACK,
        lower: 0,
        upper: 1,
      }),
    ).toBeCloseTo(0.37, 10);
    expect(
      getLoanLtvAtTrackX({
        x: 11 + 296 * 0.376,
        ...TRACK,
        lower: 0,
        upper: 1,
      }),
    ).toBeCloseTo(0.38, 10);
  });

  it('stops at what is borrowed already and at Max LTV', () => {
    // A finger past either end, or past the limits, stays within them
    expect(
      getLoanLtvAtTrackX({ x: -40, ...TRACK, lower: 0.2, upper: 0.76 }),
    ).toBe(0.2);
    expect(
      getLoanLtvAtTrackX({
        x: 11 + 296 * 0.1,
        ...TRACK,
        lower: 0.2,
        upper: 0.76,
      }),
    ).toBe(0.2);
    expect(
      getLoanLtvAtTrackX({
        x: 11 + 296 * 0.9,
        ...TRACK,
        lower: 0.2,
        upper: 0.76,
      }),
    ).toBe(0.76);
    expect(
      getLoanLtvAtTrackX({ x: 500, ...TRACK, lower: 0.2, upper: 0.76 }),
    ).toBe(0.76);
  });

  it('keeps the lower bound on a track with no room to move', () => {
    expect(
      getLoanLtvAtTrackX({ x: 10, width: 0, inset: 11, lower: 0.3, upper: 1 }),
    ).toBe(0.3);
    expect(
      getLoanLtvAtTrackX({ x: 10, width: 22, inset: 11, lower: 0, upper: 1 }),
    ).toBe(0);
  });

  it('lands where the thumb is drawn for the value it sets', () => {
    for (const value of [0, 0.13, 0.5, 0.76, 1]) {
      const x = getLoanLtvTrackX({ value, ...TRACK });
      expect(
        getLoanLtvAtTrackX({ x, ...TRACK, lower: 0, upper: 1 }),
      ).toBeCloseTo(value, 10);
    }
  });
});

describe('getLoanLtvTrackX', () => {
  it('places a value along the thumb travel, clamped to it', () => {
    expect(getLoanLtvTrackX({ value: 0, ...TRACK })).toBe(11);
    expect(getLoanLtvTrackX({ value: 0.5, ...TRACK })).toBe(159);
    expect(getLoanLtvTrackX({ value: 1, ...TRACK })).toBe(307);
    expect(getLoanLtvTrackX({ value: 1.4, ...TRACK })).toBe(307);
    expect(getLoanLtvTrackX({ value: -0.2, ...TRACK })).toBe(11);
  });
});

describe('getLoanLtvLabelLeft', () => {
  it('centres the label under its place', () => {
    expect(getLoanLtvLabelLeft({ at: 0.5, ...TRACK, labelWidth: 80 })).toBe(
      119,
    );
  });

  it('moves the label in at either end of the bar', () => {
    expect(getLoanLtvLabelLeft({ at: 0.02, ...TRACK, labelWidth: 80 })).toBe(0);
    expect(getLoanLtvLabelLeft({ at: 0.97, ...TRACK, labelWidth: 80 })).toBe(
      238,
    );
  });
});
