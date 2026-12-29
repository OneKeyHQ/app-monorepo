import { resolveOverviewCols } from './overviewColsResolver';

describe('resolveOverviewCols', () => {
  it('returns 4 when gtXl is true, beside the docked trade column', () => {
    expect(resolveOverviewCols({ gtXl: true, gtLg: true, docked: true })).toBe(
      4,
    );
  });

  it('returns 5 when gtXl is true without the docked trade column', () => {
    expect(resolveOverviewCols({ gtXl: true, gtLg: true })).toBe(5);
  });

  it('returns 4 when gtLg is true and gtXl is false', () => {
    expect(resolveOverviewCols({ gtXl: false, gtLg: true })).toBe(4);
  });

  it('returns 3 when no flag is true', () => {
    expect(resolveOverviewCols({ gtXl: false, gtLg: false })).toBe(3);
  });

  it('treats missing flags as false', () => {
    expect(resolveOverviewCols({})).toBe(3);
  });
});
