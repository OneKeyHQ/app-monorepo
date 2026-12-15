import { positionTableColumns } from './positionTableLayout';

// QA 035, 037, 039: the product owner's "put it at the end" (12-09, 12-10)
describe('the holding tables columns', () => {
  it("keeps the row's button as the last cell, only where a table has one", () => {
    const withButtons = positionTableColumns({ hasActions: true });
    const without = positionTableColumns({ hasActions: false });
    expect(Object.keys(withButtons)).toEqual([
      'inset',
      'first',
      'second',
      'value',
      'action',
    ]);
    expect(withButtons.action).toEqual({ width: 112, flexShrink: 0 });
    expect(without.action).toBeUndefined();
  });

  it('starts the amounts at one x in every table, with buttons or without', () => {
    const withButtons = positionTableColumns({ hasActions: true });
    const without = positionTableColumns({ hasActions: false });
    expect(withButtons.first).toEqual(without.first);
    expect(withButtons.second).toEqual(without.second);
    expect(withButtons.value).toEqual(without.value);
    expect(withButtons.first.width).toBe(240);
  });

  it('keeps the chevron room of the total above it, never less than the row inset', () => {
    expect(positionTableColumns({ hasActions: true }).inset).toEqual({
      pl: 8,
      pr: 8,
    });
    expect(
      positionTableColumns({ hasActions: true, endInset: 24 }).inset,
    ).toEqual({ pl: 8, pr: 24 });
    expect(
      positionTableColumns({ hasActions: false, endInset: 0 }).inset.pr,
    ).toBe(8);
  });
});
