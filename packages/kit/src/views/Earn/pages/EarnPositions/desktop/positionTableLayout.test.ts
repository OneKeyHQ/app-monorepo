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

  // OK-69316: the pair fits on one line, and a narrow window gives the room
  // back to the amounts
  it('widens only the button cell for Supply beside Withdraw', () => {
    const pair = positionTableColumns({
      hasActions: true,
      hasSupplyAction: true,
    });
    const { action, ...columns } = positionTableColumns({ hasActions: true });
    expect(pair).toEqual({
      ...columns,
      action: { ...action, width: 'clamp(112px, 100% - 512px, 192px)' },
    });
  });

  it('starts the amounts at one x in every table, with buttons or without', () => {
    const withButtons = positionTableColumns({ hasActions: true });
    const without = positionTableColumns({ hasActions: false });
    expect(withButtons.first).toEqual(without.first);
    expect(withButtons.second).toEqual(without.second);
    expect(withButtons.value).toEqual(without.value);
    expect(withButtons.first.width).toBe(240);
  });

  it.each([true, false])(
    'insets detail rows without moving amounts off the second figure (actions: %s)',
    (hasActions) => {
      const detail = positionTableColumns({ hasActions, isUnderFigures: true });
      const portfolio = positionTableColumns({ hasActions });
      expect(detail.inset).toEqual({ px: '$2' });
      expect(detail.header).toEqual({ bg: '$bgSubdued', borderRadius: '$1' });
      expect(detail.first.width).toBe('calc((100% + 16px) / 3 - 20px)');
      expect(detail.second).toEqual(portfolio.second);
      expect(detail.value).toEqual(portfolio.value);
      expect(portfolio.header).toBeUndefined();
    },
  );

  it('starts on the edge of the titles above it, and keeps the chevron room of a total', () => {
    expect(positionTableColumns({ hasActions: true }).inset).toEqual({ pr: 0 });
    expect(
      positionTableColumns({ hasActions: true, endInset: 24 }).inset,
    ).toEqual({ pr: 24 });
  });
});
