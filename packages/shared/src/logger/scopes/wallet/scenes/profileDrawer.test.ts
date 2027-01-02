import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';

import { ProfileDrawerScene } from './profileDrawer';

const serverOnly = [expect.objectContaining({ type: 'server' })];

describe('ProfileDrawerScene', () => {
  const scene = new ProfileDrawerScene();
  const emitLog = jest
    .spyOn(scene, '_emitLog')
    .mockImplementation(() => undefined);
  beforeEach(() => emitLog.mockClear());

  it('reports a clicked recent feature to the server by its id alone', () => {
    scene.recentFeatureClicked({ featureId: 'device' });
    expect(emitLog.mock.calls).toEqual([
      ['recentFeatureClicked', [{ featureId: 'device' }], serverOnly],
    ]);
  });

  it('drops anything a caller adds to the id', () => {
    const extra = {
      featureId: 'device' as IRecentFeatureId,
      updatedAt: 1,
      count: 2,
      params: { address: 'fake' },
    };
    scene.recentFeatureClicked(extra);
    expect(emitLog.mock.calls[0][1]).toEqual([{ featureId: 'device' }]);
  });

  it('takes listed features only', () => {
    // @ts-expect-error not a recorded feature
    scene.recentFeatureClicked({ featureId: 'backup' });
    // @ts-expect-error no other field
    scene.recentFeatureClicked({ featureId: 'device', updatedAt: 1 });
    expect(emitLog).toHaveBeenCalledTimes(2);
  });
});
