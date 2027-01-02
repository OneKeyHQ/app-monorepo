import { PerpTokenSelectorScene } from './tokenSelector';

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

describe('PerpTokenSelectorScene', () => {
  it('logs search metrics without the typed text', () => {
    const scene = new PerpTokenSelectorScene();
    const emitLog = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    const metrics = {
      resultCount: 2,
      activeTab: 'all',
      sortField: 'volume24h',
      sortDirection: 'desc',
      walletType: 'hd',
    };

    scene.perpTokenSelectorSearch({ ...metrics, query: 'eth' });

    expect(emitLog).toHaveBeenCalledWith(
      'perpTokenSelectorSearch',
      [metrics],
      logTypes,
    );
  });
});
