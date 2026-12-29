import { EPerpPageEnterSource } from '../type';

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

  it('keeps storage diagnostics local and omits fields outside the payload', () => {
    const scene = new CommonScene();
    const emitLog = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    const params = {
      stage: 'prepareReadFailed' as const,
      errorName: 'ReadFailed' as const,
      key: 'display/0xabc',
      error: new Error('private backend detail'),
    };
    scene.perpSplitStorageFailed(params);
    expect(emitLog).toHaveBeenCalledWith(
      'perpSplitStorageFailed',
      [{ stage: 'prepareReadFailed', errorName: 'ReadFailed' }],
      [expect.objectContaining({ type: 'local', level: 'warn' })],
    );
  });
});

it('sends the Perps page mode and its origin without unrelated settings', () => {
  const scene = new CommonScene();
  const emitLog = jest
    .spyOn(scene, '_emitLog')
    .mockImplementation(() => undefined);
  const fields = {
    source: EPerpPageEnterSource.TabBar,
    walletType: 'hd',
    tradingUiMode: 'simple',
    tradingUiModeOrigin: 'upgradeDefault',
    tradingUiModeSource: 'modeSelector',
  } as const;
  const params = { ...fields, skipOrderConfirm: true };
  scene.perpPageView(params);
  expect(emitLog).toHaveBeenCalledWith(
    'perpPageView',
    [{ ...fields, pageName: 'Perp' }],
    expect.arrayContaining([expect.objectContaining({ type: 'server' })]),
  );
});
