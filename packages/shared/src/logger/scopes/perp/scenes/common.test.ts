import { CommonScene } from './common';

describe('Perps resync diagnostics', () => {
  it('emits only the stage and classification to the local logger', () => {
    const scene = new CommonScene();
    const emitLog = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    const params = {
      stage: 'patchMismatch' as const,
      errorName: 'Unknown' as const,
      message: 'private RPC payload',
    };
    scene.assetCtxsSnapshotRequestFailed(params);
    expect(emitLog).toHaveBeenCalledWith(
      'assetCtxsSnapshotRequestFailed',
      [{ stage: 'patchMismatch', errorName: 'Unknown' }],
      [expect.objectContaining({ type: 'local', level: 'warn' })],
    );
  });
});
