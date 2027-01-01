import {
  resolveWalletMoreGridSections,
  resolveWalletMoreTileWidth,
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
      ['tools', ['copy', 'explorer', 'bulkCopyAddresses', 'addressRiskCheck']],
    ]);
  });

  it('keeps approvals above the Prime tools, side by side', () => {
    const [tools] = resolveWalletMoreGridSections([
      'addressRiskCheck',
      'bulkCopyAddresses',
      'sign',
      'approvals',
      'explorer',
      'copy',
    ]);
    expect(tools.keys).toEqual([
      'copy',
      'explorer',
      'approvals',
      'sign',
      'bulkCopyAddresses',
      'addressRiskCheck',
    ]);
  });

  it('leaves out a section without entries', () => {
    expect(resolveWalletMoreGridSections(['copy']).map((s) => s.id)).toEqual([
      'tools',
    ]);
  });
});

describe('resolveWalletMoreTileWidth', () => {
  it('fits two tiles and their gap in whole device pixels', () => {
    expect(resolveWalletMoreTileWidth(362, 3)).toBe(175);
    // iPhone SE: 323pt at 2x does not divide evenly.
    expect(resolveWalletMoreTileWidth(335, 2)).toBe(161.5);
    for (const [width, ratio] of [
      [335, 2],
      [353, 3],
      [371.428_57, 2.625],
      [500, 2],
    ]) {
      const tile = resolveWalletMoreTileWidth(width, ratio);
      expect(Number.isInteger(Math.round(tile * ratio * 1e6) / 1e6)).toBe(true);
      const slack = width - (tile * 2 + 12);
      expect(slack).toBeGreaterThanOrEqual(-1e-6);
      expect(slack).toBeLessThan(2 / ratio);
    }
  });
});
