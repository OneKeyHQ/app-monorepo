import {
  resolveWalletMoreGridRows,
  resolveWalletMoreGridSections,
  resolveWalletMoreRowWidths,
} from './WalletMoreLayouts';

describe('resolveWalletMoreGridSections', () => {
  const zcashLike = [
    'explorer',
    'copy',
    'bulkSend',
    'bulkCopyAddresses',
    'addressRiskCheck',
  ];

  it('keeps the fixed order and skips missing entries', () => {
    expect(
      resolveWalletMoreGridSections(zcashLike).map((s) => [s.id, s.keys]),
    ).toEqual([
      ['assets', ['bulkSend']],
      ['tools', ['copy', 'bulkCopyAddresses', 'explorer', 'addressRiskCheck']],
    ]);
  });

  it('leaves out a section without entries', () => {
    expect(resolveWalletMoreGridSections(['copy']).map((s) => s.id)).toEqual([
      'tools',
    ]);
  });
});

describe('resolveWalletMoreGridRows', () => {
  it('fills every row and never leaves a lone tile under a full row', () => {
    expect(resolveWalletMoreGridRows(0)).toEqual([]);
    expect(resolveWalletMoreGridRows(1)).toEqual([1]);
    expect(resolveWalletMoreGridRows(4)).toEqual([2, 2]);
    expect(resolveWalletMoreGridRows(5)).toEqual([3, 2]);
    expect(resolveWalletMoreGridRows(7)).toEqual([3, 2, 2]);
    expect(resolveWalletMoreGridRows(9)).toEqual([3, 3, 3]);
    for (let count = 2; count <= 16; count += 1) {
      const rows = resolveWalletMoreGridRows(count);
      expect(rows.reduce((sum, n) => sum + n, 0)).toBe(count);
      expect(rows.every((n) => n === 2 || n === 3)).toBe(true);
    }
  });
});

describe('resolveWalletMoreRowWidths', () => {
  it('ends rows of two and three on the same right edge', () => {
    // iPhone SE: 319pt for three tiles at 2x does not divide evenly.
    expect(resolveWalletMoreRowWidths(335, 3, 2)).toEqual([106.5, 106.5, 106]);
    expect(resolveWalletMoreRowWidths(335, 2, 2)).toEqual([163.5, 163.5]);
    for (const [width, ratio] of [
      [335, 2],
      [362, 3],
      [353, 3],
      [371.428_57, 2.625],
    ]) {
      for (const columns of [1, 2, 3]) {
        const widths = resolveWalletMoreRowWidths(width, columns, ratio);
        const right = widths.reduce((sum, w) => sum + w, 0) + 8 * (columns - 1);
        expect(Math.abs(right - width)).toBeLessThanOrEqual(0.5 / ratio);
      }
    }
  });
});
