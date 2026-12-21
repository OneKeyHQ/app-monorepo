import { capYourLoansPending, splitYourLoans } from './yourLoansFold';

// Each loan is its Health Factor here; healthy from 1.5
const split = (factors: number[], failedCount = 0) =>
  splitYourLoans({
    loans: factors,
    failedCount,
    isHealthy: (factor) => factor >= 1.5,
  });

describe('splitYourLoans', () => {
  it('keeps a row for every loan up to six, all healthy too', () => {
    expect(split([1.6, 1.7, 1.8, 1.9, 2, 2.1])).toEqual({
      leading: [],
      healthy: [1.6, 1.7, 1.8, 1.9, 2, 2.1],
      folded: [],
    });
  });

  it('from seven shows the first five and folds the healthy rest', () => {
    expect(split([1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2])).toEqual({
      leading: [],
      healthy: [1.6, 1.7, 1.8, 1.9, 2],
      folded: [2.1, 2.2],
    });
  });

  it('leads with the loans at risk and never folds them', () => {
    expect(split([1.08, 1.32, 1.65, 1.78, 1.92, 2.15, 2.4, 2.75])).toEqual({
      leading: [1.08, 1.32],
      healthy: [1.65, 1.78, 1.92],
      folded: [2.15, 2.4, 2.75],
    });
  });

  it('counts a failed read as a row that never folds', () => {
    expect(split([1.6, 1.7, 1.8, 1.9, 2, 2.1], 1)).toEqual({
      leading: [],
      healthy: [1.6, 1.7, 1.8, 1.9],
      folded: [2, 2.1],
    });
  });

  it('folds every healthy loan once five rows are at risk', () => {
    expect(split([1.1, 1.2, 1.3, 1.4, 1.45, 1.6, 1.7])).toEqual({
      leading: [1.1, 1.2, 1.3, 1.4, 1.45],
      healthy: [],
      folded: [1.6, 1.7],
    });
  });

  it('folds nothing when only one loan would fold', () => {
    expect(split([1.1, 1.2, 1.3, 1.4, 1.42, 1.45, 1.6])).toEqual({
      leading: [1.1, 1.2, 1.3, 1.4, 1.42, 1.45],
      healthy: [1.6],
      folded: [],
    });
  });
});

describe('capYourLoansPending', () => {
  it('holds a place for every loan to come under seven', () => {
    expect(
      capYourLoansPending({ pendingCount: 2, loadedCount: 3, shownCount: 3 }),
    ).toBe(2);
  });

  it('holds no more places than the fold shows rows', () => {
    expect(
      capYourLoansPending({ pendingCount: 8, loadedCount: 0, shownCount: 0 }),
    ).toBe(5);
    expect(
      capYourLoansPending({ pendingCount: 6, loadedCount: 2, shownCount: 2 }),
    ).toBe(3);
    expect(
      capYourLoansPending({ pendingCount: 3, loadedCount: 5, shownCount: 5 }),
    ).toBe(0);
  });
});
